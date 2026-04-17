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
    .slice(0, 10)
    .map(
      (p, i) =>
        `${i + 1}. ${p.product_name ?? "-"} / 원료: ${(p.functional_ingredients ?? [])
          .slice(0, 5)
          .join(", ")}`
    )
    .join("\n");

  const ingredientsSnippet = topIngredients
    .map(
      (s, i) =>
        `${i + 1}. ${s.ingredient} (${s.count}건, ${(s.frequency * 100).toFixed(0)}%)` +
        (s.dosageSamples.length > 0
          ? ` 함량 예: ${s.dosageSamples
              .slice(0, 2)
              .map((d) => d.amount)
              .join(", ")}`
          : "")
    )
    .join("\n");

  const prompt = `당신은 건강기능식품 개발 컨설턴트입니다. 아래를 참고해 한국어로 간결히 답하세요.

[컨셉] ${concept}
[키워드] ${keywords.join(", ")}
[총 매칭] DB에 총 ${totalMatched.toLocaleString()}건의 유사 제품이 등록됨.

[상위 매칭 샘플]
${productsSnippet || "(없음)"}

[빈도 높은 기능성 원료]
${ingredientsSnippet || "(없음)"}

요구사항:
1) summary: "총 ${totalMatched.toLocaleString()}건" 수치를 언급하고 시장 포지션을 설명. 2~3문장, 300자 이내.
2) ingredientSuggestions: 주력 성분 3~4개 + 차별화 보조 성분 1~2개 (총 4~6개). reason 은 한 문장 40자 이내. dosageHint 는 있으면 20자 이내.

반드시 완결된 JSON 하나로만 출력. 마크다운 펜스 금지. 포맷:
{
  "summary": "...",
  "ingredientSuggestions": [
    { "ingredient": "...", "reason": "...", "frequency": 0.42, "dosageHint": "..." }
  ]
}`;

  try {
    const response = await client.messages.create({
      model,
      max_tokens: 3000,
      messages: [{ role: "user", content: prompt }],
    });
    const text = response.content
      .filter((c) => c.type === "text")
      .map((c) => (c as { type: "text"; text: string }).text)
      .join("\n");

    const parsed = safeJson(text);
    if (
      parsed &&
      typeof parsed.summary === "string" &&
      Array.isArray(parsed.ingredientSuggestions)
    ) {
      return parsed as CurationResult;
    }
    console.error(
      "[curator] LLM response did not match expected schema. stop_reason:",
      (response as any).stop_reason,
      "raw text (first 600):",
      text.slice(0, 600)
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
  try {
    return JSON.parse(text);
  } catch {
    /* fall through */
  }
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) {
    try {
      return JSON.parse(fenced[1]);
    } catch {
      /* fall through */
    }
  }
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
