// 식약처 건강기능식품 종합정보 서비스(data.mfds.go.kr/hid)에서 신규 신고 제품을 모아
// public.health_foods 에 넣는다. 기존 "Mfds daily collector"(브라우저 예약 작업)를 대체한다.
//
// - 이미 있는 신고번호는 건드리지 않고, 없는 제품만 추가한다.
// - 1) 백필: collector_state.backfill_from 이후 빠진 제품을 페이지 단위로 이어서 채운다.
//   2) 백필이 끝나면: 11시간마다 최근 10일치 목록을 훑어 늦게 올라온 제품까지 채운다.
// - pg_cron 이 5분마다 부른다. 할 일이 없으면 바로 끝난다. 동시 실행은 collector_claim 으로 막는다.

import { createClient } from "npm:@supabase/supabase-js@2";
import { parseDosages } from "./parse.ts";

const BASE = "https://data.mfds.go.kr";
const STATE_ID = "mfds-health-foods";
const PAGE_SIZE = 100;
const TIME_BUDGET_MS = 100_000; // 함수 실행 제한 안쪽에서 끝낸다
const DAILY_EVERY_HOURS = 11;
const DAILY_LOOKBACK_DAYS = 10;
const DETAIL_CONCURRENCY = 4;
const MAX_PAGES_PER_RUN = 3; // 함수의 CPU 한도 안에서 끝나도록 한 번에 조금씩

const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

type ListItem = {
  prdlstRptRgstrNo: string; // 상세 조회용 원장번호
  prdlstRptNo: string; // 품목제조신고번호
  prdlstNm: string;
  bsshNm: string;
  ftnltClsfCdNm: string; // "눈, 혈행" 같은 기능성 분류
  rptYmd: string; // YYYY-MM-DD
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function form(obj: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(obj)) fd.append(k, v);
  return fd;
}

async function fetchWithRetry(url: string, init: RequestInit, tries = 4): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, init);
      if (r.ok) return r;
      last = new Error(`HTTP ${r.status}`);
    } catch (e) {
      last = e;
    }
    await sleep(1500 * (i + 1));
  }
  throw last;
}

async function fetchList(page: number): Promise<ListItem[]> {
  const r = await fetchWithRetry(`${BASE}/hid/opbaa01/prdtSrchLstSelect.do`, {
    method: "POST",
    body: form({
      buttonName: "searchBtn", isSearchCondition: "true", pageIndex: String(page),
      recordCountPerPage: String(PAGE_SIZE), isSearchAll: "false",
      typeCondition: "", searchCondition: "", rwmtCondition: "", ftnCondition: "",
    }),
  });
  const j = await r.json();
  return (j.prdtSrchLst ?? []) as ListItem[];
}

// 상세 페이지는 HTML 파서 대신 가벼운 문자열 처리로 읽는다 (Edge Function CPU 한도 때문).
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·" };
function cellText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) =>
      e[0] === "#"
        ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
        : ENTITIES[e.toLowerCase()] ?? m)
    .trim()
    .replace(/\s+/g, " ");
}
function tablesOf(html: string): string[] {
  return html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
}
function rowsOf(table: string): string[][] {
  return (table.match(/<tr[\s\S]*?<\/tr>/gi) ?? []).map((tr) =>
    (tr.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) ?? []).map((c) => cellText(c.replace(/^<t[hd][^>]*>|<\/t[hd]>$/gi, "")))
  );
}

function uniqueTags(raw: string | null | undefined): string | null {
  const tags = [...new Set((raw ?? "").split(",").map((t) => t.trim()).filter(Boolean))];
  return tags.length ? tags.join(", ") : null;
}

async function fetchDetail(item: ListItem) {
  const r = await fetchWithRetry(`${BASE}/hid/opbab01/prdtDtlInfo.do`, {
    method: "POST",
    body: form({
      entryfir: "true", prdlstRptRgstrNo: item.prdlstRptRgstrNo, pageIndex: "1",
      buttonName: "searchBtn", isSearchCondition: "false", isSearchAll: "true",
      searchType: "1", recordCountPerPage: "10",
    }),
  });
  const tables = tablesOf(await r.text());
  const info: Record<string, string> = {};
  if (tables[1]) {
    for (const cells of rowsOf(tables[1])) {
      if (cells.length >= 2) info[cells[0]] = cells[1];
    }
  }
  const ingredients = (t: string | undefined): string[] =>
    t
      ? rowsOf(t).slice(1)
          .map((cells) => (cells.length >= 2 ? cells[1] : ""))
          .filter((s) => s && s !== "내용이 없습니다.")
      : [];

  const reportNumber = info["신고번호"] || item.prdlstRptNo;
  const reg = info["등록일자"];
  const qs = info["기준 및 규격"] || null;
  if (!reportNumber) return null;

  return {
    report_number: reportNumber,
    product_name: info["제품명"] || item.prdlstNm || null,
    manufacturer: info["제조사명"] || item.bsshNm || null,
    registered_at: /^\d{4}-\d{2}-\d{2}$/.test(reg ?? "") ? reg : item.rptYmd || null,
    functionality: uniqueTags(item.ftnltClsfCdNm),
    shelf_life: info["유통기한"] || null,
    physical_properties: info["성상"] || null,
    dosage_method: info["섭취량/섭취방법"] || null,
    packaging_material: info["포장재질(방법)"] || null,
    functionality_details: info["기능성 내용"] || null,
    storage_standards: info["보존 및 유통기준"] || null,
    precautions: info["섭취 시 주의사항"] || null,
    quality_standards: qs,
    ingredient_dosages: parseDosages(qs),
    functional_ingredients: ingredients(tables[2]),
    other_ingredients: ingredients(tables[3]),
    capsule_ingredients: ingredients(tables[4]),
    detail_url: `${BASE}/hid/opbab01/prdtDtlInfo.do`,
    collected_at: new Date().toISOString(),
  };
}

type Stats = { pages: number; listed: number; inserted: number; already: number; failed: number; oldest: string | null };

/** 목록 한 페이지: DB에 없는 제품만 상세를 받아 넣는다. */
async function processPage(page: number, stats: Stats, onlyFrom?: string) {
  const list = await fetchList(page);
  stats.pages++;
  if (list.length === 0) return { list, done: true };

  let items = list.filter((i) => i.prdlstRptNo);
  if (onlyFrom) items = items.filter((i) => i.rptYmd >= onlyFrom);
  stats.listed += items.length;
  const oldest = list[list.length - 1]?.rptYmd ?? null;
  if (oldest && (!stats.oldest || oldest < stats.oldest)) stats.oldest = oldest;

  const nos = items.map((i) => i.prdlstRptNo);
  const { data: existing, error } = nos.length
    ? await sb.from("health_foods").select("report_number").in("report_number", nos)
    : { data: [], error: null };
  if (error) throw error;
  const have = new Set((existing ?? []).map((r: any) => r.report_number));
  const missing = items.filter((i) => !have.has(i.prdlstRptNo));
  stats.already += items.length - missing.length;

  const rows: any[] = [];
  for (let i = 0; i < missing.length; i += DETAIL_CONCURRENCY) {
    const chunk = missing.slice(i, i + DETAIL_CONCURRENCY);
    const results = await Promise.allSettled(chunk.map(fetchDetail));
    for (const r of results) {
      if (r.status === "fulfilled" && r.value) rows.push(r.value);
      else stats.failed++;
    }
    await sleep(150);
  }

  if (rows.length) {
    const { data, error: insErr } = await sb
      .from("health_foods")
      .upsert(rows, { onConflict: "report_number", ignoreDuplicates: true })
      .select("id");
    if (insErr) throw insErr;
    stats.inserted += data?.length ?? 0;
  }
  return { list, done: false };
}

Deno.serve(async () => {
  const started = Date.now();
  const { data: state, error: claimErr } = await sb
    .rpc("collector_claim", { p_id: STATE_ID, p_min_gap_seconds: 240 })
    .maybeSingle();
  if (claimErr) return json({ ok: false, error: claimErr.message }, 500);
  // 거절되면 행이 없다. 혹시 빈 값으로 채운 행이 와도 시작하지 않는다.
  if (!state || !(state as any).id) return json({ ok: true, skipped: "다른 실행이 최근에 시작됨" });

  const s = state as any;
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10); // KST
  const dailyDue =
    !s.last_daily_at || Date.now() - new Date(s.last_daily_at).getTime() >= DAILY_EVERY_HOURS * 3600_000;
  const mode = !s.backfill_done ? "backfill" : dailyDue ? "daily" : "idle";
  if (mode === "idle") return json({ ok: true, mode });

  const stats: Stats = { pages: 0, listed: 0, inserted: 0, already: 0, failed: 0, oldest: null };
  const { data: run } = await sb.from("collector_runs")
    .insert({ collector: STATE_ID, mode }).select("id").single();

  let note = "";
  try {
    if (mode === "backfill") {
      let page: number = s.backfill_next_page;
      let finished = false;
      for (let n = 0; n < MAX_PAGES_PER_RUN && Date.now() - started < TIME_BUDGET_MS; n++) {
        const { list, done } = await processPage(page, stats, s.backfill_from);
        const pageOldest = list[list.length - 1]?.rptYmd;
        page++;
        finished = done || Boolean(pageOldest && pageOldest < s.backfill_from);
        // 페이지마다 진행 위치를 저장해, 중간에 멈춰도 다음 실행이 이어서 한다.
        // 백필을 마친 직후에도 최근분 스캔이 한 번 돌도록 last_daily_at 은 그대로 둔다.
        await sb.from("collector_state").update({
          backfill_next_page: page, backfill_done: finished, updated_at: new Date().toISOString(),
        }).eq("id", STATE_ID);
        if (finished) break;
        await sleep(300);
      }
      note = finished ? "백필 완료" : `다음 페이지 ${page}`;
    } else {
      const from = new Date(Date.now() + 9 * 3600_000 - DAILY_LOOKBACK_DAYS * 86400_000)
        .toISOString().slice(0, 10);
      let page = 1;
      for (let n = 0; n < MAX_PAGES_PER_RUN && Date.now() - started < TIME_BUDGET_MS; n++) {
        const { list, done } = await processPage(page, stats, from);
        const pageOldest = list[list.length - 1]?.rptYmd;
        if (done || (pageOldest && pageOldest < from)) break;
        page++;
        await sleep(300);
      }
      await sb.from("collector_state").update({
        last_daily_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("id", STATE_ID);
      note = `${from}~${today} 확인`;
    }
  } catch (e) {
    note = `오류: ${e instanceof Error ? e.message : String(e)}`;
  }

  if (run?.id) {
    await sb.from("collector_runs").update({
      finished_at: new Date().toISOString(), pages: stats.pages, listed: stats.listed,
      inserted: stats.inserted, already: stats.already, failed: stats.failed,
      oldest_seen: stats.oldest, note,
    }).eq("id", run.id);
  }
  return json({ ok: !note.startsWith("오류"), mode, ...stats, note, ms: Date.now() - started });
});
