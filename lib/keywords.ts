import Anthropic from "@anthropic-ai/sdk";

/**
 * LLM 기반으로 자유 서술형 "컨셉"에서 건기식 DB 검색에 쓸
 * 핵심 키워드 배열을 뽑아낸다. API 키가 없으면 fallback 으로
 * 간단한 공백 기준 분해를 수행.
 */
export async function extractKeywords(concept: string): Promise<string[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const mainModel = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-6";
  // 키워드 뽑기는 짧고 단순한 작업이라 빠른 모델로 충분하다. 첫 결과가 뜨는 시간을 줄이는 핵심.
  const fastModel = process.env.ANTHROPIC_FAST_MODEL ?? "claude-haiku-4-5";

  if (!apiKey) {
    return fallbackKeywords(concept);
  }

  const client = new Anthropic({ apiKey });

  // 빠른 모델이 이 키로 안 되면(모델 없음 등) 기존 모델로 한 번 더 시도한다.
  for (const model of fastModel === mainModel ? [mainModel] : [fastModel, mainModel]) {
    const result = await tryExtract(client, model, concept);
    if (result) return result;
  }
  return fallbackKeywords(concept);
}

async function tryExtract(
  client: Anthropic,
  model: string,
  concept: string
): Promise<string[] | null> {
  try {
    const response = await client.messages.create({
      model,
      max_tokens: 400,
      system:
        "당신은 한국 식약처(MFDS) 건강기능식품 데이터베이스를 검색하기 위한 키워드 추출 도우미입니다. " +
        "사용자가 제시한 신제품 '컨셉'을 분석해 DB에서 비슷한 제품을 찾기 위한 한국어 검색 키워드를 뽑습니다. " +
        "키워드는 (1) 기능성(예: 눈 건강, 간 건강, 면역, 피로개선, 체지방) 관련 단어, " +
        "(2) 대표 기능성 원료명(예: 루테인, 밀크씨슬, 비타민D, 프로바이오틱스, 홍삼), " +
        "(3) 타겟/상황 단어는 제외합니다. " +
        "반드시 JSON만 출력하세요. 포맷: {\"keywords\": [\"...\", \"...\"]} . 최대 8개.",
      messages: [
        {
          role: "user",
          content: `컨셉: ${concept}\n\n위 컨셉에 해당하는 검색 키워드를 뽑아주세요.`,
        },
      ],
    });

    const text = response.content
      .filter((c) => c.type === "text")
      .map((c) => (c as { type: "text"; text: string }).text)
      .join("\n");

    const parsed = safeJsonParse(text);
    if (parsed && Array.isArray(parsed.keywords)) {
      const cleaned = parsed.keywords
        .filter((x: unknown): x is string => typeof x === "string")
        .map((x: string) => x.trim())
        .filter(Boolean);
      if (cleaned.length > 0) return cleaned.slice(0, 8);
    }
  } catch (err) {
    console.error(`[keywords] LLM extraction failed (model=${model}):`, err);
  }
  return null;
}

function fallbackKeywords(concept: string): string[] {
  return concept
    .replace(/[.,/#!?$%^&*;:{}=\-_`~()\[\]"'\n]/g, " ")
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 8);
}

function safeJsonParse(text: string): any | null {
  // Extract JSON blob even if model wraps in ```json ... ```
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}
