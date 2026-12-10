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
   - 시장의 주류 성분을 말할 때는 반드시 위 [빈도 높은 기능성 원료] 목록의 상위 성분을 빈도 순서대로 근거로 삼을 것.
   - 위 데이터에 없는 수치·시장 규모·성장률·"블루오션" 같은 판단을 지어내지 말 것.
2) ingredientSuggestions: 주력 성분 3~4개 + 차별화 보조 성분 1~2개 (총 4~6개). reason 은 한 문장 40자 이내.
   - 주력 성분은 [빈도 높은 기능성 원료] 목록에서 고르고, ingredient 이름은 목록에 적힌 원료명을 그대로 쓸 것.
   - 차별화 성분은 목록 밖에서 골라도 되지만, 그 경우 frequency 는 넣지 말 것.
   - dosageHint 는 위 "함량 예"에 있는 값만 20자 이내로 옮겨 적고, 없으면 생략할 것.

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
      return withDataFrequencies(parsed as CurationResult, ingredients);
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

/**
 * 매칭 0건일 때의 고정 응답. LLM 을 호출하지 않는다.
 * 0건은 "시장이 없다"가 아니라 "검색어가 DB 표현과 안 맞았다"일 가능성이 크므로
 * 시장 판단 없이 검색어 조정만 안내한다.
 */
export function noMatchCuration(): CurationResult {
  return {
    summary:
      "DB에서 유사 제품을 찾지 못했습니다. 매칭 0건은 시장이 비어 있다는 뜻이 아니라 검색어가 DB의 표현과 맞지 않았을 가능성이 큽니다. 원료명(예: 루테인, 홍삼)이나 기능성(예: 눈 건강, 피로개선)을 넣어 다시 시도해 보세요.",
    ingredientSuggestions: [],
  };
}

/**
 * LLM 이 돌려준 frequency 는 신뢰하지 않고, 실제 집계값으로 덮어쓴다.
 * 집계 목록에 없는 성분(차별화 성분 등)은 frequency 를 비운다.
 */
function withDataFrequencies(
  result: CurationResult,
  stats: IngredientStat[]
): CurationResult {
  const key = (s: string) => s.replace(/[\s()\[\]{}\-_,.·]/g, "").toLowerCase();
  const byName = new Map(stats.map((s) => [key(s.ingredient), s]));
  return {
    summary: result.summary,
    ingredientSuggestions: result.ingredientSuggestions
      .filter((s) => s && typeof s.ingredient === "string")
      .map((s) => {
        const k = key(s.ingredient);
        let stat = byName.get(k);
        if (!stat) {
          // "마리골드꽃추출물 (루테인·지아잔틴)" 처럼 설명이 붙은 경우 앞부분으로 재시도
          // 가장 긴 이름부터 비교해 "비타민B2" 가 "비타민B" 로 잘못 붙지 않게 한다.
          const names = [...byName.keys()].sort((a, b) => b.length - a.length);
          const hit = names.find((name) => name.length >= 2 && k.startsWith(name));
          if (hit) stat = byName.get(hit);
        }
        return {
          ingredient: s.ingredient,
          reason: s.reason ?? "",
          frequency: stat ? stat.frequency : undefined,
          dosageHint: s.dosageHint || undefined,
        };
      }),
  };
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
      : noMatchCuration().summary;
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
