import Anthropic from "@anthropic-ai/sdk";

/**
 * AI 서술: 계산된 사실(JSON)만 근거로 문장을 만든다.
 * 화면에서는 모두 "AI 작성"으로 표시하고, 사실 항목과 섞지 않는다.
 * 판매량·가격·리뷰·성공 확률처럼 자료가 없는 내용은 만들지 않게 한다.
 */

export type MarketView = {
  verdict: "높음" | "보통" | "낮음" | "판단 보류";
  reason: string; // 시장에서 통할지 판단 이유
  size: string; // 시장 규모 해석 (대리 지표 기준)
  growth: string; // 성장성 해석
  competition: string; // 경쟁 강도·진입 난이도
  risk: string; // 가장 큰 위험
  check: string; // 판단이 바뀔 신호 (신고·검색 자료에서 볼 수 있는 것)
};

export type ConceptNarrative = {
  id: string;
  market: MarketView | null;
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
- 사실에 없는 섭취 상황(식사 대용, 잠들기 전 등), 가격대, 유통 채널, 소비자 심리를 지어내지 않습니다. 고객은 대상 정보와 식약처 기능성 표현에서만 끌어냅니다.
- 외부 자료(판매가, 리뷰, 오픈마켓 순위 등)를 조사하라고 권하지 않습니다. 이 분석이 가진 자료(식약처 신고, 네이버 검색 추이) 안에서만 판단합니다.
- 판매·구매 반응 자료가 없다는 점은 판단 근거가 아니라 한계로만 짧게 언급합니다.
- 의학적 효능을 단정하지 않고, 식약처 기능성 표현 범위를 넘는 주장을 하지 않습니다.
- 한국어로, 상품기획자가 바로 쓸 수 있게 짧고 구체적으로 씁니다. 각 항목 1~2문장, 120자 이내.
- 콘셉트는 c1 같은 내부 번호가 아니라 이름(label)으로 부릅니다.
- 문장은 "~예요/~해요/~이에요"로 끝나는 말투로 씁니다. "~다", "~습니다"로 끝내지 않습니다.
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
        properties: {
          id: str,
          market: {
            type: "object",
            properties: {
              verdict: { type: "string", enum: ["높음", "보통", "낮음", "판단 보류"] },
              reason: str,
              size: str,
              growth: str,
              competition: str,
              risk: str,
              check: str,
            },
            required: ["verdict", "reason", "size", "growth", "competition", "risk", "check"],
          },
          one_liner: str,
          customer: str,
          buy_reason: str,
          differentiation: str,
          change_spec: str,
        },
        required: ["id", "market", "one_liner", "customer", "buy_reason", "differentiation", "change_spec"],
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

const MARKET_RULES = `시장성 평가(market) 규칙:
- 판매액 자료가 없으므로 원화 시장 규모·판매량·점유율을 숫자로 추정하지 않습니다. market_size_proxies(신고 수, 전체 신고 중 비중, 제조사 수, 비타민 대비 검색 규모)만으로 규모를 해석합니다.
- verdict는 "높음/보통/낮음/판단 보류" 중 하나. 기준: 검색 규모가 의미 있고(비타민의 수 % 이상) 검색과 신고가 함께 늘면 높음, 한쪽만 늘거나 규모가 작으면 보통, 검색과 신고가 함께 줄거나 규모가 매우 작으면 낮음, 검색 자료가 없고 제품도 적으면 판단 보류.
- competition은 제조사 수와 상위 3개 제조사 비중으로 경쟁 강도와 진입 난이도를 말합니다.
- check는 이 판단이 바뀔 신호 하나를 신고·검색 자료로 씁니다 (예: "'갱년기 회화나무' 검색이 3개월 연속 늘면 보통 → 높음", "최근 3개월 신고가 월 3건 아래로 줄면 낮음").
- 각 항목 90자 이내, 숫자를 근거로 씁니다.`;

const CONCEPT_SCHEMA = (NARRATIVE_SCHEMA.properties.concepts as any).items;
const DECISION_SCHEMA = NARRATIVE_SCHEMA.properties.decision;

function readConcept(c: any): ConceptNarrative {
  return {
    id: s(c?.id, 5),
    market:
      c?.market && typeof c.market === "object"
        ? {
            verdict: (["높음", "보통", "낮음", "판단 보류"].includes(c.market.verdict) ? c.market.verdict : "판단 보류") as MarketView["verdict"],
            reason: s(c.market.reason, 200),
            size: s(c.market.size, 200),
            growth: s(c.market.growth, 200),
            competition: s(c.market.competition, 200),
            risk: s(c.market.risk, 200),
            check: s(c.market.check, 200),
          }
        : null,
    oneLiner: s(c?.one_liner),
    customer: s(c?.customer),
    buyReason: s(c?.buy_reason),
    differentiation: s(c?.differentiation, 300),
    changeSpec: s(c?.change_spec, 300),
  };
}

/**
 * 방향마다 따로(동시에) 쓰고, 투자 판단은 한 번 더 쓴다.
 * 한 번에 쓰면 길어져 시간이 오래 걸리므로 나눠서 기다리는 시간을 줄인다.
 */
export async function writeNarrative(facts: any): Promise<Narrative | null> {
  const base = `당신은 건강기능식품 상품기획 컨설턴트입니다. 분석 엔진이 계산한 사실을 받아 기획자가 읽을 문장을 씁니다.
${RULES}`;
  const concepts: any[] = Array.isArray(facts?.concepts) ? facts.concepts.slice(0, 4) : [];
  if (concepts.length === 0) return null;
  const shared = { idea: facts.idea, target: facts.target, user_phrase: facts.user_phrase, official_claims: facts.official_claims, direct_competitors: facts.direct_competitors, characteristic_ingredients: facts.characteristic_ingredients };

  const conceptCalls = concepts.map((c) =>
    callJson(
      `${base}
${MARKET_RULES}
지금은 방향 하나(id: ${c.id})만 씁니다. 이 방향이 시장에서 통할지, 규모와 성장성, 경쟁 강도를 먼저 평가하고, 이어서 콘셉트·고객·차별화를 씁니다.`,
      `공통 사실:\n${JSON.stringify(shared)}\n\n이 방향의 사실:\n${JSON.stringify(c)}`,
      1800,
      CONCEPT_SCHEMA
    ).then((out) => (out ? readConcept({ ...out, id: c.id }) : null))
  );
  const decisionCall = callJson(
    `${base}
여러 방향 중 우선 볼 방향(first)과 차순위(second)를 비교해, 지금 이 방향을 먼저 볼 이유, 가장 강한 반대 근거, 추천을 바꿀 조건을 씁니다. 각 90자 이내.`,
    `facts:\n${JSON.stringify({ ...shared, decision: facts.decision, concepts: concepts.map((c) => ({ id: c.id, label: c.label, growth: c.growth, market_size_proxies: c.market_size_proxies })) })}`,
    800,
    DECISION_SCHEMA
  );
  const [results, decision] = await Promise.all([Promise.all(conceptCalls), decisionCall]);
  const ok = results.filter((x): x is ConceptNarrative => !!x);
  if (ok.length === 0) return null;
  return {
    concepts: ok,
    decision: decision ? { whyNow: s(decision.why_now, 400), counter: s(decision.counter, 400), changeIf: s(decision.change_if, 400) } : null,
  };
}

export async function writePlan(facts: any): Promise<PlanSheet | null> {
  const system = `당신은 건강기능식품 상품기획자입니다. 선택한 콘셉트의 사실로 한 장짜리 제품 기획안을 씁니다.
${RULES}
- price_basis: 판매가 자료(retail)가 비어 있으면 가격을 제시하지 말고 "판매가 자료가 없어 가격대는 정하지 않았어요"라고만 씁니다. 대신 신고 자료로 볼 수 있는 원가 관련 사실(표시량, 원료 수, 제형)을 한 문장 덧붙일 수 있습니다.
- specs: 원료·표시량·제형을 3~5개 항목으로. 식약처 1일 기준 범위를 벗어나는 함량을 제안하지 않습니다.
- first_test: 지금 가진 근거 수준에 맞는 첫 검증 과제 하나. 외부 자료 조사가 아니라 시제품·고객 반응 확인처럼 기획자가 직접 할 일로 씁니다.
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
