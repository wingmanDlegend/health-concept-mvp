import Anthropic from "@anthropic-ai/sdk";
import type { ScoredProduct } from "./matcher";
import type { IngredientStat } from "./analyzer";

export type CurationResult = {
  summary: string;
  ingredientSuggestions: Array<{
    ingredient: string;
    reason: string;
    frequency?: number;
    dosageHint?: string;
  }>;
};

/**
 * LLM 이 (1) 매칭 결과 요약 + (2) 상품성 높은 성분을 설명한다.
 * API 키가 없거나 호출이 실패하면 통계 기반 텍스트만 돌려준다.
 *
 * @param totalMatched DB 에서 실제로 매칭된 총 제품 수 (products 배열은 상위 N 개만 들어옴)
 */
export async function curate(
  concept: string,
  keywords: string[],
  products: ScoredProduct[],
  ingredients: IngredientStat[],
  totalMatched: number
): Promise<CurationResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-6";

  const topIngredients = ingredients.slice(0, 10);

  if (!apiKey) {
    return fallbackCuration(concept, totalMatched, topIngredients);
  }

  const client = new Anthropic({ apiKey });

  const productsSnippet = products
    .slice(0, 12)
    .map(
      (p, i) =>
        `${i + 1}. [${p.id}] ${p.product_name ?? "-"} / 제조: ${p.manufacturer ?? "-"} / 기능성: ${p.functionality ?? "-"} / 원료: ${(p.functional_ingredients ?? []).slice(0, 6).join(", ")}`
    )
    .join("\n");

  const ingredientsSnippet = topIngredients
    .map(
      (s, i) =>
        `${i + 1}. ${s.ingredient} - 빈도 ${s.count}건 (${(s.frequency * 100).toFixed(1)}%)` +
        (s.dosageSamples.length > 0
          ? `; 함량 예: ${s.dosageSamples
              .slice(0, 3)
              .map((d) => d.amount)
              .join(", ")}`
          : "")
    )
    .join("\n");

  const prompt = `당신은 건강기능식품 개발 컨설턴트입니다. 아래 정보를 바탕으로 한국어로 답하세요.

[사용자 컨셉]
${concept}

[추출 키워드]
${keywords.join(", ")}

[DB 전체 매칭 통계]
총 ${totalMatched.toLocaleString()}건의 유사 제품이 DB에 등록되어 있음. 아래는 그중 점수 상위 ${products.length}건.

[상위 매칭 제품 샘플]
${productsSnippet || "(없음)"}

[유사 제품에서 빈도 높은 기능성 원료]
${ingredientsSnippet || "(없음)"}

위 정보를 바탕으로:
1) 이 컨셉이 시장에서 어떤 포지션을 가질지 2~3문장 요약. 반드시 "총 ${totalMatched.toLocaleString()}건" 이라는 수치를 자연스럽게 언급할 것.
2) 상품성 높은 성분 구성을 추천. 이미 빈도가 높은 '주력 성분' 3~5개 + 차별화 포인트가 될 수 있는 '보조 성분' 1~3개를 함께 제안하고, 각 성분마다 왜 포함해야 하는지 한 문장 이유.

반드시 JSON 으로만 출력 (다른 텍스트, 마크다운 펜스 없이). 포맷:
{
  "summary": "...",
  "ingredientSuggestions": [
    { "ingredient": "...", "reason": "...", "frequency": 0.42, "dosageHint": "..." }
  ]
}`;

  try {
    const response = await client.messages.create({
      model,
      max_tokens: 1200,
      messages: [{ role: "user", content: prompt }],
    });
    const text = response.content
      .filter((c) => c.type === "text")
      .map((c) => (c as { type: "text"; text: string }).text)
      .join("\n");

    const parsed = safeJson(text);
    if (parsed && parsed.summary && Array.isArray(parsed.ingredientSuggestions)) {
      return parsed as CurationResult;
    }
    console.error(
      "[curator] LLM response did not match expected schema. raw text:",
      text.slice(0, 500)
    );
  } catch (err) {
    console.error("[curator] LLM call failed:", err);
  }

  return fallbackCuration(concept, totalMatched, topIngredients);
}

function fallbackCuration(
  concept: string,
  totalMatched: number,
  topIngredients: IngredientStat[]
): CurationResult {
  const summary =
    totalMatched > 0
      ? `"${concept}" 관련해서 DB에 총 ${totalMatched.toLocaleString()}건의 유사 제품이 등록되어 있습니다. ${
          totalMatched > 100
            ? "이미 경쟁이 치열한 시장이므로 차별화 성분 구성이 중요합니다."
            : "경쟁은 존재하지만 아직 여지가 있는 시장입니다."
        }`
      : `"${concept}" 관련 제품이 DB에 거의 없습니다. 블루오션일 수 있으나 수요 검증이 선행되어야 합니다.`;
  return {
    summary,
    ingredientSuggestions: topIngredients.map((s) => ({
      ingredient: s.ingredient,
      reason: `유사 컨셉 제품의 ${(s.frequency * 100).toFixed(
        1
      )}% (${s.count}건) 에서 사용되는 대표 성분`,
      frequency: s.frequency,
      dosageHint: s.dosageSamples[0]?.amount,
    })),
  };
}

function safeJson(text: string): any | null {
  // Try direct parse first (in case model returned clean JSON)
  try {
    return JSON.parse(text);
  } catch {
    /* fall through */
  }
  // Strip markdown code fences if present
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) {
    try {
      return JSON.parse(fenced[1]);
    } catch {
      /* fall through */
    }
  }
  // Fallback: grab the first {...} blob
  const match = text.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      return JSON.parse(match[0]);
    } catch {
      /* fall through */
    }
  }
  return null;
}
