import Anthropic from "@anthropic-ai/sdk";

/**
 * AI 서술: 계산된 사실(JSON)만 근거로 문장을 만든다.
 * 화면에서는 모두 "AI 작성"으로 표시하고, 사실 항목과 섞지 않는다.
 * 판매량·가격·리뷰·성공 확률처럼 자료가 없는 내용은 만들지 않게 한다.
 */

export type ConceptNarrative = {
  id: string;
  oneLiner: string; // 제품 콘셉트 한 문장
  customer: string; // 주요 고객
  buyReason: string; // 구매 이유 (가설)
  differentiation: string; // 가장 유력한 차별화 지점
  changeSpec: string; // 직접 경쟁 품목 대비 우리가 바꿀 만한 사양
};

export type DecisionNarrative = { whyNow: string; counter: string; changeIf: string };

export type Narrative = { concepts: ConceptNarrative[]; decision: DecisionNarrative | null };

export type PlanSheet = {
  target: string;
  concept: string;
  competitor: string;
  switchReason: string;
  specs: string[];
  priceBasis: string;
  firstTest: string;
};

const RULES = `규칙:
- 주어진 사실(facts)에 있는 숫자와 이름만 씁니다. 사실에 없는 판매량, 매출, 리뷰, 평점, 가격, 성공 확률, 순위를 만들지 않습니다.
- 판매·구매 반응 자료가 없다는 점을 숨기지 않습니다.
- 의학적 효능을 단정하지 않고, 식약처 기능성 표현 범위를 넘는 주장을 하지 않습니다.
- 한국어로, 상품기획자가 바로 쓸 수 있게 짧고 구체적으로 씁니다. 각 항목 1~2문장, 120자 이내.
- 콘셉트는 c1 같은 내부 번호가 아니라 이름(label)으로 부릅니다.
- 결과는 answer 도구로 제출합니다.`;

/**
 * 구조화된 출력: 도구 호출 형식으로 받아 JSON 깨짐(따옴표·쉼표 누락)을 막는다.
 */
async function callJson(system: string, user: string, maxTokens: number, schema: Record<string, unknown>): Promise<any | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey });
  const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-6";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await client.messages.create({
        model,
        max_tokens: maxTokens,
        system,
        tools: [{ name: "answer", description: "결과를 이 형식으로 제출합니다.", input_schema: schema as any }],
        tool_choice: { type: "tool", name: "answer" },
        messages: [{ role: "user", content: user }],
      });
      const block = res.content.find((c) => c.type === "tool_use");
      if (block && block.type === "tool_use") return block.input;
    } catch (e) {
      console.error("[narrative] 실패", e);
    }
  }
  return null;
}

const str = { type: "string" };
const NARRATIVE_SCHEMA = {
  type: "object",
  properties: {
    decision: {
      type: "object",
      properties: { why_now: str, counter: str, change_if: str },
      required: ["why_now", "counter", "change_if"],
    },
    concepts: {
      type: "array",
      items: {
        type: "object",
        properties: { id: str, one_liner: str, customer: str, buy_reason: str, differentiation: str, change_spec: str },
        required: ["id", "one_liner", "customer", "buy_reason", "differentiation", "change_spec"],
      },
    },
  },
  required: ["decision", "concepts"],
};
const PLAN_SCHEMA = {
  type: "object",
  properties: {
    target: str,
    concept: str,
    competitor: str,
    switch_reason: str,
    specs: { type: "array", items: str },
    price_basis: str,
    first_test: str,
  },
  required: ["target", "concept", "competitor", "switch_reason", "specs", "price_basis", "first_test"],
};

const safeParse = (t: string) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};
const s = (v: unknown, max = 220) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function writeNarrative(facts: any): Promise<Narrative | null> {
  const system = `당신은 건강기능식품 상품기획 컨설턴트입니다. 분석 엔진이 계산한 사실을 받아 기획자가 읽을 문장을 씁니다.
${RULES}
출력 형식:
{"concepts":[{"id":"c1","one_liner":"제품 콘셉트 한 문장","customer":"주요 고객","buy_reason":"구매 이유(가설임을 전제로)","differentiation":"차별화 후보 중 가장 유력한 것 하나와 이유","change_spec":"직접 경쟁 품목 대비 바꿀 만한 사양"}],
 "decision":{"why_now":"우선 콘셉트를 먼저 볼 이유","counter":"가장 강한 반대 근거","change_if":"추천을 바꿀 조건"}}`;
  const out = await callJson(system, `facts:\n${JSON.stringify(facts)}`, 4000, NARRATIVE_SCHEMA);
  if (!out) return null;
  return {
    concepts: (Array.isArray(out.concepts) ? out.concepts : []).slice(0, 4).map((c: any) => ({
      id: s(c?.id, 5),
      oneLiner: s(c?.one_liner),
      customer: s(c?.customer),
      buyReason: s(c?.buy_reason),
      differentiation: s(c?.differentiation, 300),
      changeSpec: s(c?.change_spec, 300),
    })),
    decision: (out.decision = typeof out.decision === "string" ? safeParse(out.decision) : out.decision)
      ? { whyNow: s(out.decision.why_now, 400), counter: s(out.decision.counter, 400), changeIf: s(out.decision.change_if, 400) }
      : null,
  };
}

export async function writePlan(facts: any): Promise<PlanSheet | null> {
  const system = `당신은 건강기능식품 상품기획자입니다. 선택한 콘셉트의 사실로 한 장짜리 제품 기획안을 씁니다.
${RULES}
- price_basis: 판매가 자료(retail)가 비어 있으면 가격을 제시하지 말고 "경쟁 상품 판매가 미확인"이라고 쓴 뒤, 어떤 상품의 어떤 값을 조사해야 하는지 씁니다.
- specs: 원료·표시량·제형을 3~5개 항목으로. 식약처 1일 기준 범위를 벗어나는 함량을 제안하지 않습니다.
- first_test: 지금 가진 근거 수준에 맞는 첫 검증 과제 하나.
출력 형식:
{"target":"","concept":"","competitor":"","switch_reason":"","specs":["",""],"price_basis":"","first_test":""}`;
  const out = await callJson(system, `facts:\n${JSON.stringify(facts)}`, 1400, PLAN_SCHEMA);
  if (!out) return null;
  return {
    target: s(out.target),
    concept: s(out.concept),
    competitor: s(out.competitor, 300),
    switchReason: s(out.switch_reason, 300),
    specs: (Array.isArray(out.specs) ? out.specs : []).map((x: unknown) => s(x, 160)).filter(Boolean).slice(0, 6),
    priceBasis: s(out.price_basis, 300),
    firstTest: s(out.first_test, 300),
  };
}
