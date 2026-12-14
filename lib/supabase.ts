import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  // We throw only when the client is actually requested server-side.
  // This avoids build-time crashes when env vars aren't wired yet.
  // eslint-disable-next-line no-console
  console.warn(
    "[supabase] NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY is not set."
  );
}

export const supabase = createClient(url ?? "", anonKey ?? "", {
  auth: { persistSession: false },
  // Next.js 는 서버의 fetch 결과를 기본으로 캐시한다. DB 조회는 항상 최신이어야 하므로 끈다.
  // (무거운 동향 집계는 lib/trends.ts 에서 데이터 버전별로 따로 캐시한다.)
  global: {
    fetch: (input: RequestInfo | URL, init?: RequestInit) =>
      fetch(input, { ...init, cache: "no-store" }),
  },
});

export type HealthFood = {
  id: number;
  report_number: string | null;
  product_name: string | null;
  manufacturer: string | null;
  registered_at: string | null;
  functionality: string | null;
  functionality_details: string | null;
  functional_ingredients: string[] | null;
  other_ingredients: string[] | null;
  ingredient_dosages:
    | Array<{
        ingredient?: string;
        amount?: string;
        per_serving?: string;
        range?: string;
      }>
    | null;
  detail_url: string | null;
  recognition_nos?: string[] | null; // 개별인정형 원료 인정번호
  api_listed?: boolean | null; // false = 식약처 목록에서 빠짐(생산 중단·철회 추정)
};
