import { supabase, type HealthFood } from "./supabase";

export type ScoredProduct = HealthFood & { score: number; matched: string[] };

const SELECT_COLS =
  "id,product_name,manufacturer,registered_at,functionality,functionality_details,functional_ingredients,ingredient_dosages,detail_url";

/**
 * 키워드 목록으로 health_foods 테이블을 조회하고
 * 점수순으로 정렬된 모든 매칭 제품을 반환한다.
 *
 * 상위 N 개 자르기는 호출자(API 라우트)가 책임진다 -
 * 그래야 "총 매칭 개수" 와 "UI에 보여줄 개수" 를 분리할 수 있다.
 *
 * 성능 주의:
 *  - product_name / functionality / functionality_details 는 pg_trgm GIN 인덱스가 붙어
 *    있지만 한국어 1글자 패턴(예: '%눈%')은 트라이그램 선택도가 낮아 seq scan 이 된다.
 *    -> ILIKE 대상 키워드는 length >= 2 로 제한.
 *  - functional_ingredients 배열 && 는 GIN 인덱스로 커버되므로 모든 키워드 허용.
 */
export async function searchProducts(
  keywords: string[]
): Promise<ScoredProduct[]> {
  if (keywords.length === 0) return [];

  const ilikeKeywords = keywords
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 6);

  const combined = new Map<number, HealthFood>();

  // 1) 텍스트 ILIKE 조회 (키워드 길이 >= 2 만)
  if (ilikeKeywords.length > 0) {
    const escaped = ilikeKeywords.map(escapeForIlike);
    const orClauses: string[] = [];
    for (const kw of escaped) {
      orClauses.push(`product_name.ilike.%${kw}%`);
      orClauses.push(`functionality.ilike.%${kw}%`);
      orClauses.push(`functionality_details.ilike.%${kw}%`);
    }
    const { data, error } = await supabase
      .from("health_foods")
      .select(SELECT_COLS)
      .or(orClauses.join(","))
      .limit(500);
    if (error) {
      console.error("[matcher] supabase error (text):", error);
    } else if (data) {
      for (const row of data) combined.set(row.id, row as HealthFood);
    }
  }

  // 2) 배열 overlaps - GIN 인덱스 사용, 모든 키워드 허용
  const { data: arr, error: aerr } = await supabase
    .from("health_foods")
    .select(SELECT_COLS)
    .overlaps("functional_ingredients", keywords)
    .limit(500);
  if (aerr) {
    console.error("[matcher] supabase error (array):", aerr);
  } else if (arr) {
    for (const row of arr) combined.set(row.id, row as HealthFood);
  }

  const scored: ScoredProduct[] = [];
  for (const row of combined.values()) {
    const { score, matched } = scoreProduct(row, keywords);
    if (score > 0) scored.push({ ...row, score, matched });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored;
}

function scoreProduct(
  row: HealthFood,
  keywords: string[]
): { score: number; matched: string[] } {
  let score = 0;
  const matched = new Set<string>();
  const hay = [
    row.product_name ?? "",
    row.functionality ?? "",
    row.functionality_details ?? "",
    (row.functional_ingredients ?? []).join(" "),
  ]
    .join(" ")
    .toLowerCase();

  for (const kw of keywords) {
    const k = kw.toLowerCase();
    if (!k) continue;
    if (hay.includes(k)) {
      score += 1;
      matched.add(kw);
    }
    if (
      row.functional_ingredients?.some((i) => i?.toLowerCase().includes(k))
    ) {
      score += 1;
    }
    if (row.functionality?.toLowerCase().includes(k)) {
      score += 1;
    }
  }
  return { score, matched: [...matched] };
}

function escapeForIlike(s: string): string {
  return s.replace(/[,()]/g, " ").trim();
}
