import { supabase, type HealthFood } from "./supabase";

export type ScoredProduct = HealthFood & { score: number; matched: string[] };

/**
 * DB 조회 자체가 실패했을 때 던지는 에러.
 * 빈 결과(= 0건 매칭)와 구분하기 위해 별도 타입으로 둔다.
 * 이전에는 에러를 로그만 남기고 빈 배열을 돌려줘서,
 * DB가 꺼져 있어도 "0건 → 블루오션" 같은 잘못된 결론이 나갔다.
 */
export class DatabaseUnavailableError extends Error {
  constructor(public readonly causeDetail?: unknown) {
    super("건기식 DB에 연결하지 못했습니다.");
    this.name = "DatabaseUnavailableError";
  }
}

const SELECT_COLS =
  "id,product_name,manufacturer,registered_at,functionality,functionality_details,functional_ingredients,ingredient_dosages,detail_url,recognition_nos,api_listed";

/**
 * 키워드 목록으로 health_foods 테이블을 조회하고
 * 점수순으로 정렬된 모든 매칭 제품을 반환한다.
 *
 * 상위 N 개 자르기는 호출자(API 라우트)가 책임진다 -
 * 그래야 "총 매칭 개수" 와 "UI에 보여줄 개수" 를 분리할 수 있다.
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

  // 1) 텍스트 ILIKE: search_text(제품명+기능성+기능성 상세, DB 자동 생성 컬럼)의
  //    trigram 인덱스 한 개로 찾는다. 예전엔 컬럼 3개 × 키워드라 조건이 3배였다.
  // 2) 원재료 배열 overlaps: GIN 인덱스, 모든 키워드 허용
  // 두 조회는 서로 독립이라 동시에 보낸다.
  const textQuery =
    ilikeKeywords.length > 0
      ? supabase
          .from("health_foods")
          .select(SELECT_COLS)
          .or(
            ilikeKeywords
              .map(escapeForIlike)
              .map((kw) => `search_text.ilike.%${kw}%`)
              .join(",")
          )
          .limit(500)
      : null;
  const arrayQuery = supabase
    .from("health_foods")
    .select(SELECT_COLS)
    .overlaps("functional_ingredients", keywords)
    .limit(500);

  const [textRes, arrRes] = await Promise.all([textQuery, arrayQuery]);

  if (textRes?.error) {
    console.error("[matcher] supabase error (text):", textRes.error);
    throw new DatabaseUnavailableError(textRes.error);
  }
  if (arrRes.error) {
    console.error("[matcher] supabase error (array):", arrRes.error);
    throw new DatabaseUnavailableError(arrRes.error);
  }
  for (const row of textRes?.data ?? []) combined.set(row.id, row as HealthFood);
  for (const row of arrRes.data ?? []) combined.set(row.id, row as HealthFood);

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
