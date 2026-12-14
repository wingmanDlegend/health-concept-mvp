// 식약처 오픈API I0030(건강기능식품 품목제조 신고사항 현황)을 받아
// 1) public.mfds_i0030 에 원본 그대로, 2) public.health_foods 에 분석용으로 정리해 넣는다.
// 2026-12-14 크롤링 수집기(mfds-collector)를 대체했다.
//
// - 전체 동기화: 1,000건씩 끊어 처음부터 끝까지 받는다. 한 번 실행에 MAX_CALLS_PER_RUN 번만 부르고 위치를 저장한다.
// - 전체가 끝나면: INCREMENTAL_EVERY_HOURS 마다 '변경일자(CHNG_DT) 이후' 자료만 받아 신규·수정분을 반영한다.
// - 인증키는 Supabase 비밀값 MFDS_API_KEY 에서 읽고, 응답·로그에 절대 남기지 않는다.
// - pg_cron 이 몇 분마다 부른다. 동시 실행은 mfds_api_state.lock_until 로 막는다.

import { createClient } from "npm:@supabase/supabase-js@2";
import { parseDosages } from "./parse.ts";
import { deriveFunctionTags } from "./tags.ts";

const SERVICE = "I0030";
const API = "https://openapi.foodsafetykorea.go.kr/api";
const PAGE = 1000; // API 한 번에 받을 수 있는 최대 건수
const MAX_CALLS_PER_RUN = 5; // 함량 해석까지 하므로 CPU 한도 안쪽으로
const TIME_BUDGET_MS = 100_000;
const LOCK_SECONDS = 240;
const INCREMENTAL_EVERY_HOURS = 6;
const INCREMENTAL_OVERLAP_DAYS = 3; // 늦게 반영되는 수정분을 놓치지 않도록 겹쳐서 받는다

const KEY = Deno.env.get("MFDS_API_KEY") ?? "";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const safe = (s: string) => (KEY ? s.replaceAll(KEY, "***") : s);

type Row = Record<string, string>;

/** API 한 번 호출. 오류 메시지에 인증키가 섞이지 않게 가린다. */
async function call(start: number, end: number, extra = ""): Promise<{ total: number; rows: Row[] }> {
  const url = `${API}/${encodeURIComponent(KEY)}/${SERVICE}/json/${start}/${end}${extra ? "/" + extra : ""}`;
  let lastErr = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      const svc = body[SERVICE] ?? body;
      const code: string = svc?.RESULT?.CODE ?? body?.RESULT?.CODE ?? "";
      if (code === "INFO-200") return { total: 0, rows: [] }; // 해당 자료 없음
      if (code !== "INFO-000") throw new Error(`API ${code} ${svc?.RESULT?.MSG ?? body?.RESULT?.MSG ?? ""}`);
      return { total: Number(svc.total_count ?? 0), rows: svc.row ?? [] };
    } catch (e) {
      lastErr = safe(String((e as Error)?.message ?? e));
      if (attempt < 3) await sleep(1500 * attempt);
    }
  }
  throw new Error(lastErr);
}

const ymd = (s?: string) => (s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);

function toRecord(r: Row, now: string) {
  return {
    report_number: r.PRDLST_REPORT_NO,
    license_no: r.LCNS_NO || null,
    product_name: r.PRDLST_NM || null,
    manufacturer: r.BSSH_NM || null,
    registered_at: ymd(r.PRMS_DT),
    mfds_updated_at: ymd(r.LAST_UPDT_DTM),
    production_ended: r.PRODUCTION === "예" ? true : r.PRODUCTION === "아니오" ? false : null,
    raw: r,
    synced_at: now,
  };
}

/** "A(고시형), B(지아잔틴함유)(제2025-70호), C" → ["A","B","C"]. 괄호 안 쉼표는 나누지 않는다. */
function splitList(raw?: string): string[] {
  if (!raw) return [];
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of raw) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out
    .map((s) => {
      let t = s.trim();
      // 끝에 붙은 괄호 설명(고시형·인정번호·함유 성분)은 떼어 이름만 남긴다
      while (/\s*\([^()]*\)\s*$/.test(t) && t.replace(/\s*\([^()]*\)\s*$/, "").trim()) {
        t = t.replace(/\s*\([^()]*\)\s*$/, "").trim();
      }
      return t;
    })
    .filter(Boolean);
}

const recognitionNos = (raw?: string) =>
  [...new Set([...(raw ?? "").matchAll(/제\s?(\d{4}-\d{1,4})\s?호/g)].map((m) => m[1]))];

/** API 한 줄 → health_foods 한 줄 */
function toHealthFood(r: Row, now: string) {
  const tags = deriveFunctionTags(r.PRIMARY_FNCLTY);
  return {
    report_number: r.PRDLST_REPORT_NO,
    product_name: r.PRDLST_NM || null,
    manufacturer: r.BSSH_NM || null,
    registered_at: ymd(r.PRMS_DT),
    functionality: tags.length ? tags.join(", ") : null,
    functionality_details: r.PRIMARY_FNCLTY || null,
    shelf_life: r.POG_DAYCNT || null,
    physical_properties: r.DISPOS || null,
    dosage_method: r.NTK_MTHD || null,
    packaging_material: r.FRMLC_MTRQLT || null,
    storage_standards: r.CSTDY_MTHD || null,
    precautions: r.IFTKN_ATNT_MATR_CN || null,
    quality_standards: r.STDR_STND || null,
    ingredient_dosages: parseDosages(r.STDR_STND),
    functional_ingredients: splitList(r.INDIV_RAWMTRL_NM),
    other_ingredients: splitList(r.ETC_RAWMTRL_NM),
    capsule_ingredients: splitList(r.CAP_RAWMTRL_NM),
    license_no: r.LCNS_NO || null,
    product_type: r.PRDLST_CDNM || null,
    product_shape: r.PRDT_SHAP_CD_NM || null,
    indicator_ingredients: r.RAWMTRL_NM || null,
    recognition_nos: recognitionNos(r.INDIV_RAWMTRL_NM),
    mfds_updated_at: ymd(r.LAST_UPDT_DTM),
    api_listed: true,
    source: "api",
    collected_at: now,
  };
}

/** 받은 줄을 저장한다. 같은 신고번호가 한 묶음에 두 번 오면 최근 수정분만 남긴다. */
async function save(rows: Row[]) {
  const now = new Date().toISOString();
  const byNo = new Map<string, Row>();
  for (const r of rows) {
    if (!r.PRDLST_REPORT_NO) continue;
    const prev = byNo.get(r.PRDLST_REPORT_NO);
    if (!prev || (r.LAST_UPDT_DTM ?? "") >= (prev.LAST_UPDT_DTM ?? "")) byNo.set(r.PRDLST_REPORT_NO, r);
  }
  const recs = [...byNo.values()].map((r) => toRecord(r, now));
  for (let i = 0; i < recs.length; i += 500) {
    const { error } = await sb.from("mfds_i0030").upsert(recs.slice(i, i + 500), { onConflict: "report_number" });
    if (error) throw new Error(`원본 저장 실패: ${error.message}`);
  }
  const foods = [...byNo.values()].map((r) => toHealthFood(r, now));
  for (let i = 0; i < foods.length; i += 250) {
    const { error } = await sb.from("health_foods").upsert(foods.slice(i, i + 250), { onConflict: "report_number" });
    if (error) throw new Error(`health_foods 저장 실패: ${error.message}`);
  }
  return recs.length;
}

Deno.serve(async () => {
  if (!KEY) return json({ ok: false, error: "MFDS_API_KEY 비밀값이 없습니다" }, 500);

  // 실행권 잡기 (다른 실행이 돌고 있으면 건너뜀)
  const nowIso = new Date().toISOString();
  const lockUntil = new Date(Date.now() + LOCK_SECONDS * 1000).toISOString();
  const { data: claimed, error: claimErr } = await sb
    .from("mfds_api_state")
    .update({ lock_until: lockUntil, updated_at: nowIso })
    .eq("id", SERVICE)
    .or(`lock_until.is.null,lock_until.lt.${nowIso}`)
    .select();
  if (claimErr) return json({ ok: false, error: claimErr.message }, 500);
  const state = claimed?.[0];
  if (!state) return json({ ok: true, skipped: "다른 실행이 진행 중" });

  // 전체 동기화가 끝났고 변경분 확인 주기도 아직이면, 기록을 남기지 않고 바로 끝낸다.
  if (state.full_done) {
    const last = state.last_incremental ? new Date(state.last_incremental).getTime() : 0;
    if (Date.now() - last < INCREMENTAL_EVERY_HOURS * 3600_000) {
      await sb.from("mfds_api_state").update({ lock_until: null }).eq("id", SERVICE);
      return json({ ok: true, skipped: "변경분 확인 주기 전" });
    }
  }

  const started = Date.now();
  const run = { service: SERVICE, mode: "", calls: 0, fetched: 0, upserted: 0, status: "ok", message: "" };
  const patch: Record<string, unknown> = {};

  try {
    if (!state.full_done) {
      // 전체 동기화 이어서 받기
      run.mode = "full";
      let next: number = state.full_next ?? 1;
      let total: number | null = state.full_total;
      while (run.calls < MAX_CALLS_PER_RUN && Date.now() - started < TIME_BUDGET_MS) {
        const res = await call(next, next + PAGE - 1);
        run.calls++;
        total = res.total || total;
        run.fetched += res.rows.length;
        run.upserted += await save(res.rows);
        next += PAGE;
        patch.full_next = next; // 중간에 오류가 나도 여기까지 받은 위치는 남긴다
        patch.full_total = total;
        if (res.rows.length < PAGE || (total && next > total)) {
          patch.full_done = true;
          patch.last_incremental = nowIso; // 전체를 막 받았으므로 다음 변경분 확인은 주기대로
          break;
        }
      }
      run.message = `${Math.min(next - 1, total ?? next - 1)} / ${total ?? "?"}건까지`;
    } else {
      // 변경분 받기: 저장된 최신 수정일보다 며칠 앞부터
      run.mode = "incremental";
      const { data: top } = await sb
        .from("mfds_i0030")
        .select("mfds_updated_at")
        .order("mfds_updated_at", { ascending: false, nullsFirst: false })
        .limit(1);
      const base = top?.[0]?.mfds_updated_at ? new Date(top[0].mfds_updated_at) : new Date();
      base.setDate(base.getDate() - INCREMENTAL_OVERLAP_DAYS);
      const since = base.toISOString().slice(0, 10).replaceAll("-", "");
      let start = 1;
      let total = 0;
      do {
        const res = await call(start, start + PAGE - 1, `CHNG_DT=${since}`);
        run.calls++;
        total = res.total;
        run.fetched += res.rows.length;
        run.upserted += await save(res.rows);
        if (res.rows.length < PAGE) break;
        start += PAGE;
      } while (start <= total && Date.now() - started < TIME_BUDGET_MS);
      patch.last_incremental = nowIso;
      run.message = `변경일자 ${since} 이후 ${total}건`;
    }
  } catch (e) {
    run.status = "error";
    run.message = safe(String((e as Error)?.message ?? e)).slice(0, 500);
  } finally {
    await sb.from("mfds_api_state").update({ ...patch, lock_until: null, updated_at: new Date().toISOString() }).eq("id", SERVICE);
    await sb.from("mfds_api_runs").insert({ ...run, finished_at: new Date().toISOString() });
  }
  return json({ ok: run.status === "ok", ...run, ms: Date.now() - started });
});
