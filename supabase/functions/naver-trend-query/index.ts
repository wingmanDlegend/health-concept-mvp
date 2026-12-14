// 분석 화면용: 콘셉트에 직접 연결되는 검색어(예: "갱년기 영양제", "회화나무 갱년기")의 월간 검색 추이를 돌려준다.
// 범용 원료어 하나의 전체 추이를 고객 수요로 대신 쓰지 않기 위해, 분석마다 콘셉트 전용 검색어를 묶어 조회한다.
// 같은 질의는 7일 동안 demand_query_cache 에서 돌려준다. 키는 Supabase 비밀값 NAVER_CLIENT_ID / NAVER_CLIENT_SECRET.

import { createClient } from "npm:@supabase/supabase-js@2";

const API = "https://naverapihub.apigw.ntruss.com/search-trend/v1/search";
const ID = Deno.env.get("NAVER_CLIENT_ID") ?? "";
const SECRET = Deno.env.get("NAVER_CLIENT_SECRET") ?? "";
const CACHE_DAYS = 7;
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

type Group = { name: string; keywords: string[] };

function lastCompleteMonthEnd(): string {
  const now = new Date(Date.now() + 9 * 3600_000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).toISOString().slice(0, 10);
}

async function sha1(s: string) {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (!ID || !SECRET) return json({ ok: false, error: "네이버 키 없음" }, 500);
  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "잘못된 요청" }, 400);
  }
  const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
  const groups: Group[] = (Array.isArray(body?.groups) ? body.groups : [])
    .slice(0, 5)
    .map((g: any) => ({
      name: clean(g?.name),
      keywords: (Array.isArray(g?.keywords) ? g.keywords : []).map(clean).filter(Boolean).slice(0, 5),
    }))
    .filter((g: Group) => g.name && g.keywords.length);
  if (groups.length === 0) return json({ ok: false, error: "검색어가 없습니다" }, 400);

  const start = /^\d{4}-\d{2}-01$/.test(body?.start) ? body.start : "2023-01-01";
  const end = lastCompleteMonthEnd();
  const key = await sha1(JSON.stringify({ groups, start, end }));

  const { data: cached } = await sb.from("demand_query_cache").select("body, fetched_at").eq("cache_key", key).maybeSingle();
  if (cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_DAYS * 86400_000) {
    return json({ ok: true, cached: true, ...cached.body });
  }

  const r = await fetch(API, {
    method: "POST",
    headers: { "X-NCP-APIGW-API-KEY-ID": ID, "X-NCP-APIGW-API-KEY": SECRET, "Content-Type": "application/json" },
    body: JSON.stringify({
      startDate: start,
      endDate: end,
      timeUnit: "month",
      keywordGroups: groups.map((g) => ({ groupName: g.name, keywords: g.keywords })),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) return json({ ok: false, error: `네이버 응답 ${r.status}` }, 502);
  const res = await r.json();
  const out = {
    start,
    end,
    groups: (res.results ?? []).map((x: any) => ({
      name: x.title,
      keywords: x.keywords,
      data: (x.data ?? []).map((d: any) => ({ m: String(d.period).slice(0, 7), v: Number(d.ratio) })),
    })),
  };
  await sb.from("demand_query_cache").upsert({ cache_key: key, body: out, fetched_at: new Date().toISOString() });
  return json({ ok: true, cached: false, ...out });
});
