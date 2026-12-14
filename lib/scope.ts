import Anthropic from "@anthropic-ai/sdk";
import { FUNCTION_TAG_RULES } from "../supabase/functions/mfds-api-sync/tags";

/**
 * 아이디어 한 줄을 "시장 범위"로 나눈다.
 * - 타깃·핵심 필요·명시 조건·탐색 키워드를 분리하고
 * - 직접 경쟁군을 정하는 기준(기능성 태그·정의어·지정 원료)과 탐색용 연관어를 구분한다.
 *   예) "여성 갱년기 호르몬 밸런스 제품" → 기준: 갱년기 여성 / 탐색어: 대두이소플라본 …
 *   탐색어 하나만 겹치는 제품은 직접 경쟁군에 넣지 않는다.
 */
export type Scope = {
  idea: string;
  target: { label: string | null; gender: "female" | "male" | null; age: string | null };
  need: { userPhrase: string | null; functionTags: string[] };
  conditions: string[];
  definingTerms: string[];
  ingredientFocus: string[];
  exploreKeywords: string[];
  source: "ai" | "rule";
};

export const FUNCTION_TAGS = FUNCTION_TAG_RULES.map(([t]) => t);

const SYSTEM = `당신은 건강기능식품 시장 분석가입니다. 상품기획자가 적은 제품 아이디어 한 줄을 "시장 범위"로 나눕니다.
반드시 JSON만 출력합니다. 형식:
{
 "target": {"label": "타깃을 짧게(없으면 null)", "gender": "female|male|null", "age": "연령대(없으면 null)"},
 "need": {"user_phrase": "사용자가 쓴 핵심 필요 표현 그대로(예: 호르몬 밸런스)", "function_tags": ["아래 목록에서만 고름"]},
 "conditions": ["사용자가 명시한 조건: 제형, 함량, 가격, 섭취 방식 등 (없으면 빈 배열)"],
 "defining_terms": ["제품명이나 식약처 기능성 원문에서 직접 경쟁군을 가르는 말, 1~2개 (예: 갱년기)"],
 "ingredient_focus": ["사용자가 직접 이름을 댄 기능성 원료만 (없으면 빈 배열)"],
 "explore_keywords": ["탐색용 연관 원료·표현, 최대 6개 (경쟁군 기준 아님)"]
}
규칙:
- function_tags 는 다음 목록에서만 고릅니다: ${FUNCTION_TAGS.join(", ")}.
- "호르몬 밸런스", "활력"처럼 식약처 기능성 표현이 아닌 말은 user_phrase 에만 남기고, 가장 가까운 목록 태그를 function_tags 로 고릅니다.
- 성별이 드러나면 gender 를 채웁니다. 여성 갱년기 → female.
- 아이디어에 없는 원료를 ingredient_focus 에 넣지 않습니다. 연관 원료는 explore_keywords 로만 넣습니다.`;

export async function parseScope(idea: string): Promise<Scope> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (apiKey) {
    const client = new Anthropic({ apiKey });
    const models = [process.env.ANTHROPIC_FAST_MODEL ?? "claude-haiku-4-5", process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-6"];
    for (const model of [...new Set(models)]) {
      try {
        const res = await client.messages.create({
          model,
          max_tokens: 600,
          system: SYSTEM,
          messages: [{ role: "user", content: `아이디어: ${idea}` }],
        });
        const text = res.content.map((c) => (c.type === "text" ? c.text : "")).join("");
        const parsed = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
        return normalize(idea, parsed, "ai");
      } catch (e) {
        console.error(`[scope] ${model} 실패`, e);
      }
    }
  }
  return ruleScope(idea);
}

const strArr = (v: unknown, max: number) =>
  (Array.isArray(v) ? v : [])
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim())
    .filter((x) => x.length >= 1 && x.length <= 30)
    .slice(0, max);

function normalize(idea: string, p: any, source: "ai" | "rule"): Scope {
  const gender = p?.target?.gender === "female" || p?.target?.gender === "male" ? p.target.gender : detectGender(idea);
  let tags = strArr(p?.need?.function_tags, 4).filter((t) => FUNCTION_TAGS.includes(t));
  // 아이디어 문장에 기능이 직접 적혀 있으면 그 기능만 쓴다 (AI가 덧붙인 기능으로 경쟁군을 넓히지 않게)
  const stated = tagsFromText(idea);
  if (stated.length > 0) {
    const both = tags.filter((t) => stated.includes(t));
    tags = both.length ? both : stated;
  } else {
    tags = tags.slice(0, 2);
  }
  // 성별과 맞지 않는 갱년기 태그는 버린다
  if (gender === "female") tags = tags.filter((t) => t !== "갱년기 남성" && t !== "전립선");
  if (gender === "male") tags = tags.filter((t) => !["갱년기 여성", "월경 전 상태", "질 건강"].includes(t));
  const flat = idea.replace(/\s/g, "");
  const inIdea = (x: string) => x.length >= 2 && flat.includes(x.replace(/\s/g, ""));
  const focus = strArr(p?.ingredient_focus, 3).filter(inIdea);
  // 아이디어에 없는 말을 지어내지 않도록: 대상·사용자 표현·정의어는 아이디어 문장에 실제로 있는 말만 남긴다
  const rawLabel = typeof p?.target?.label === "string" ? p.target.label.slice(0, 30) : null;
  const label = rawLabel && rawLabel.split(/[\s,·/]+/).some(inIdea) ? rawLabel : null;
  const phrase = typeof p?.need?.user_phrase === "string" && inIdea(p.need.user_phrase) ? p.need.user_phrase.slice(0, 30) : null;
  const defining = strArr(p?.defining_terms, 3).filter(inIdea).filter((t) => !focus.includes(t)).slice(0, 2);
  const age = typeof p?.target?.age === "string" && /\d/.test(idea) ? p.target.age.slice(0, 20) : null;
  return {
    idea,
    target: {
      label,
      gender,
      age,
    },
    need: {
      userPhrase: phrase,
      functionTags: tags,
    },
    conditions: strArr(p?.conditions, 5).filter((c) => c.split(/\s+/).some(inIdea)),
    definingTerms: defining,
    ingredientFocus: focus,
    exploreKeywords: strArr(p?.explore_keywords, 6),
    source,
  };
}

function detectGender(text: string): "female" | "male" | null {
  if (/여성|여자|우먼|엄마|임산부|수유부/.test(text)) return "female";
  if (/남성|남자|맨즈|아빠/.test(text)) return "male";
  return null;
}

function tagsFromText(text: string): string[] {
  return FUNCTION_TAG_RULES.filter(([, re]) => re.test(text)).map(([t]) => t).slice(0, 3);
}

/** AI 를 쓸 수 없을 때: 규칙으로만 나눈다 */
export function ruleScope(idea: string): Scope {
  const words = idea
    .replace(/[.,/#!?$%^&*;:{}=\-_`~()\[\]"'+]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return normalize(idea, { explore_keywords: words.slice(0, 6), defining_terms: [] }, "rule");
}
