// 식약처 참고 자료를 통째로 받아 public.mfds_reference 에 넣는다. 자료가 작아(수백~수천 건) 매번 전체를 새로 받는다.
//  - I2710 건강기능식품 품목분류정보: 고시형 원료의 주된 기능성, 일일섭취량 상한·하한
//  - I-0040 건강기능식품 기능성 원료인정현황: 개별인정형 원료의 인정번호·인정업체·기능성·1일 섭취량
// 주 1회 pg_cron 이 부른다. 인증키는 Supabase 비밀값 MFDS_API_KEY.

import { createClient } from "npm:@supabase/supabase-js@2";

const SERVICES = ["I2710", "I-0040"];
const API = "https://openapi.foodsafetykorea.go.kr/api";
const PAGE = 1000;
const KEY = Deno.env.get("MFDS_API_KEY") ?? "";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const safe = (s: string) => (KEY ? s.replaceAll(KEY, "***") : s);

async function hash(obj: unknown) {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(JSON.stringify(obj)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function page(svc: string, start: number) {
  const r = await fetch(`${API}/${encodeURIComponent(KEY)}/${svc}/json/${start}/${start + PAGE - 1}`, {
    signal: AbortSignal.timeout(30_000),
  });
  const body = await r.json();
  const b = body[svc] ?? body;
  const code = b?.RESULT?.CODE ?? body?.RESULT?.CODE;
  if (code === "INFO-200") return { total: 0, rows: [] as Record<string, string>[] };
  if (code !== "INFO-000") throw new Error(`${svc} ${code} ${b?.RESULT?.MSG ?? ""}`);
  return { total: Number(b.total_count ?? 0), rows: (b.row ?? []) as Record<string, string>[] };
}

Deno.serve(async () => {
  if (!KEY) return Response.json({ ok: false, error: "MFDS_API_KEY 없음" }, { status: 500 });
  const report: Record<string, unknown> = {};
  for (const svc of SERVICES) {
    try {
      const started = new Date().toISOString();
      let start = 1;
      let total = 0;
      let saved = 0;
      do {
        const res = await page(svc, start);
        total = res.total;
        const recs = await Promise.all(
          res.rows.map(async (raw) => ({ service: svc, row_key: await hash(raw), raw, synced_at: new Date().toISOString() })),
        );
        const uniq = [...new Map(recs.map((r) => [r.row_key, r])).values()];
        if (uniq.length) {
          const { error } = await sb.from("mfds_reference").upsert(uniq, { onConflict: "service,row_key" });
          if (error) throw new Error(error.message);
        }
        saved += uniq.length;
        if (res.rows.length < PAGE) break;
        start += PAGE;
      } while (start <= total);
      // 이번에 다시 받지 못한 줄(삭제·수정 전 내용)은 지운다
      if (saved > 0) await sb.from("mfds_reference").delete().eq("service", svc).lt("synced_at", started);
      report[svc] = { total, saved };
    } catch (e) {
      report[svc] = { error: safe(String((e as Error)?.message ?? e)) };
    }
  }
  return Response.json({ ok: true, report });
});
