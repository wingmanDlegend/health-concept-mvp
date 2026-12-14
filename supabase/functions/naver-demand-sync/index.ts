// 네이버 검색어 트렌드(통합검색)에서 관심 원료(ingredient_watchlist)의 월간 검색 추이를 받아
// public.demand_trends 에 넣는다. 주 1회 pg_cron 이 부른다.
//
// 처음엔 쇼핑 인사이트(식품 분야)를 썼으나, 2025년 7월 네이버쇼핑 카테고리 개편 전후로 모든 원료가 한꺼번에
// 약 10분의 1로 꺾이는 단절이 있어(실수요 변화가 아님) 카테고리와 무관한 통합검색 추이로 바꿨다.
//
// 값은 '요청 안에서 가장 큰 값을 100'으로 둔 상대값이라 요청끼리 바로 비교할 수 없다.
// 그래서 매 요청에 기준어 '비타민'을 함께 넣고, 기준어의 기간 평균을 100으로 둔 지수(index_value)로 바꿔 저장한다.
// 키(Client ID/Secret)는 Supabase 비밀값 NAVER_CLIENT_ID / NAVER_CLIENT_SECRET 에서 읽는다.

import { createClient } from "npm:@supabase/supabase-js@2";

const API = "https://naverapihub.apigw.ntruss.com/search-trend/v1/search";
const ANCHOR = "비타민";
const PER_REQUEST = 4; // 기준어 + 4개 = 최대 5개 묶음
const START = "2023-01-01";

const ID = Deno.env.get("NAVER_CLIENT_ID") ?? "";
const SECRET = Deno.env.get("NAVER_CLIENT_SECRET") ?? "";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const hide = (s: string) => [ID, SECRET].filter(Boolean).reduce((a, k) => a.replaceAll(k, "***"), s);
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

/** 지난달 말일 (이번 달은 아직 다 쌓이지 않아 뺀다) */
function lastCompleteMonthEnd(): string {
  const now = new Date(Date.now() + 9 * 3600_000); // 한국 시간 기준
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  return d.toISOString().slice(0, 10);
}

function months(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}-01`);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}

async function fetchBatch(terms: { keyword: string; search_term: string }[], endDate: string) {
  const body = {
    startDate: START,
    endDate,
    timeUnit: "month",
    keywordGroups: [
      { groupName: "__anchor__", keywords: [ANCHOR] },
      ...terms.map((t) => ({ groupName: t.keyword, keywords: [t.search_term] })),
    ],
  };
  let last = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(API, {
        method: "POST",
        headers: { "X-NCP-APIGW-API-KEY-ID": ID, "X-NCP-APIGW-API-KEY": SECRET, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
      const text = await r.text();
      if (!r.ok) throw new Error(`HTTP ${r.status} ${text.slice(0, 200)}`);
      return JSON.parse(text) as { results: { title: string; data: { period: string; ratio: number }[] }[] };
    } catch (e) {
      last = hide(String((e as Error)?.message ?? e));
      await new Promise((res) => setTimeout(res, 1000 * attempt));
    }
  }
  throw new Error(last);
}

Deno.serve(async () => {
  if (!ID || !SECRET) return json({ ok: false, error: "네이버 키 비밀값이 없습니다" }, 500);
  const { data: list, error } = await sb
    .from("ingredient_watchlist")
    .select("keyword, search_term")
    .eq("active", true)
    .order("sort_order");
  if (error) return json({ ok: false, error: error.message }, 500);

  const endDate = lastCompleteMonthEnd();
  const allMonths = months(START, endDate);
  const errors: string[] = [];
  let saved = 0;

  for (let i = 0; i < (list ?? []).length; i += PER_REQUEST) {
    const batch = list!.slice(i, i + PER_REQUEST);
    try {
      const res = await fetchBatch(batch, endDate);
      const byTitle = new Map(res.results.map((r) => [r.title, new Map(r.data.map((d) => [d.period, d.ratio]))]));
      const anchor = byTitle.get("__anchor__");
      const anchorVals = allMonths.map((m) => anchor?.get(m) ?? 0);
      const anchorMean = anchorVals.reduce((a, b) => a + b, 0) / Math.max(anchorVals.length, 1);
      if (!anchorMean) throw new Error("기준어 값이 비어 있음");
      const rows = batch.flatMap((t) => {
        const series = byTitle.get(t.keyword);
        return allMonths.map((m) => {
          const raw = series?.get(m) ?? 0;
          return { keyword: t.keyword, month: m, ratio_raw: raw, index_value: Math.round((raw / anchorMean) * 100 * 100) / 100, fetched_at: new Date().toISOString() };
        });
      });
      const { error: upErr } = await sb.from("demand_trends").upsert(rows, { onConflict: "keyword,month" });
      if (upErr) throw new Error(upErr.message);
      saved += rows.length;
    } catch (e) {
      errors.push(`${batch.map((b) => b.keyword).join("/")}: ${hide(String((e as Error)?.message ?? e)).slice(0, 200)}`);
    }
  }
  return json({ ok: errors.length === 0, keywords: list?.length ?? 0, months: allMonths.length, saved, errors });
});
