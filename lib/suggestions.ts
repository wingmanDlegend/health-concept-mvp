import Anthropic from "@anthropic-ai/sdk";
import { unstable_cache } from "next/cache";
import { getSignals, type Signal } from "./market";
import { currentWindow, productsForMany, segmentize, type Row } from "./changes";
import { canonicalIngredient } from "./ingredient-names";

/**
 * 기획 방향 예시: 최근 시장 동향에서 소비자 검색과 업계 신고가 함께(또는 검색이 먼저) 늘어난 원료를 골라,
 * 그 원료의 신고 증가를 이끈 제품군(단일형·복합형, 제형, 기능성)을 바탕으로 제품 콘셉트 한 줄을 만든다.
 *
 * 근거는 검색 추이와 신고 수뿐이다. 판매·구매 반응은 없으므로 "성공 가능성"이 아니라
 * "최근 성장 신호가 있는 방향"으로만 소개한다.
 */

export type Suggestion = {
  keyword: string;
  concept: string; // 콘셉트 이름 (예: 근육 이완을 위한 마그네슘·비타민B6 액상)
  target: string | null; // 누구에게
  benefit: string | null; // 무엇을 (식약처 기능성 범위)
  format: string; // 어떻게: 구성과 제형
  pitch: string | null; // 콘셉트 설명 한두 문장 (AI)
  why: string; // 왜 지금: 사실 문장
  signal: "수요가 공급보다 빠름" | "수요·공급 동반 성장" | "신고 급증";
  signalLabel: string;
  query: string; // 분석 입력값
  basis: string[]; // 사실 근거
  seg: "single" | "complex" | null;
  href: string;
  source: "ai" | "rule";
};

const SHAPE_WORD: Record<string, string> = { 분말: "분말", 정: "정제", 캡슐: "캡슐", 젤리: "젤리", 액상: "액상", 환: "환" };
/** 받침에 맞는 을/를 (영문·숫자로 끝나는 이름도 읽는 소리로 판단) */
function eul(word: string): string {
  const last = word.trim().slice(-1);
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 ? "을" : "를";
  const digitBatchim: Record<string, boolean> = { "0": true, "1": true, "2": false, "3": true, "4": false, "5": false, "6": true, "7": true, "8": true, "9": false };
  if (last in digitBatchim) return digitBatchim[last] ? "을" : "를";
  return /[lmnr]/i.test(last) ? "을" : "를";
}
const f1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("ko-KR");

type Pick = {
  s: Signal;
  signal: Suggestion["signal"];
  baseAvg: number;
  recentAvg: number;
  recentN: number;
  supplyPct: number | null;
  driver: string | null;
  seg: Suggestion["seg"];
  shape: string | null;
  companion: string | null;
  tag: string | null;
};

function detail(s: Signal, products: Row[]): Pick | null {
  const w = currentWindow();
  const rows = products.filter((r) => r.api_listed !== false);
  if (rows.length < 3) return null;
  const seg = segmentize(rows, w, s.keyword);
  const t = seg.total;
  const supplyPct = t.baseAvg >= 1 ? Math.round((t.recentAvg / t.baseAvg - 1) * 100) : null;
  const demand = s.demandPct ?? 0;
  // 성장 신호 (판매 자료가 없어 검색과 신고만 쓴다)
  // - 동반 성장: 검색 +5% 이상, 신고 +10% 이상
  // - 수요가 공급보다 빠름: 검색 +5% 이상인데 신고는 늘지 않음 (빈자리 후보)
  // - 신고 급증: 신고 +25% 이상, 최근 3개월 6건 이상, 검색은 크게 줄지 않음(-12% 이내)
  let signal: Suggestion["signal"] | null = null;
  const sp = supplyPct ?? 0;
  if (demand >= 5 && sp >= 10) signal = "수요·공급 동반 성장";
  else if (demand >= 5 && sp < 10) signal = "수요가 공급보다 빠름";
  else if (demand >= -12 && sp >= 25 && t.recentN >= 6) signal = "신고 급증";
  if (!signal) return null;

  const recent = rows.filter(seg.inRecent);
  const pool = recent.length >= 5 ? recent : rows;
  // 제품군: 증가를 이끈 쪽이 최근 신고의 60% 이상이면 그 제품군으로 좁힌다
  const driver = seg.driver;
  const driverShare = driver && t.recentN ? driver.recentN / t.recentN : 0;
  const segKey = driver && driver.delta > 0 && driverShare >= 0.6 ? (driver.name === "단일형" ? "single" : "complex") : null;
  const scoped = segKey ? pool.filter((r) => seg.kind(r) === (segKey === "single" ? "단일형" : "복합형")) : pool;

  const top = (vals: (string | null | undefined)[]) => {
    const m = new Map<string, number>();
    for (const v of vals) if (v) m.set(v, (m.get(v) ?? 0) + 1);
    const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    return best && best[1] / Math.max(vals.length, 1) >= 0.4 ? best[0] : null;
  };
  const shape = top(scoped.map((r) => r.product_shape));
  // 가장 많이 표시한 기능성, 가장 많이 함께 쓴 원료 (제품의 30% 이상일 때만)
  const most = (lists: string[][]) => {
    const m = new Map<string, number>();
    for (const l of lists) for (const v of new Set(l)) m.set(v, (m.get(v) ?? 0) + 1);
    const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    return best && best[1] / Math.max(lists.length, 1) >= 0.3 ? best[0] : null;
  };
  const tag = most(scoped.map((r) => (r.functionality ?? "").split(",").map((x) => x.trim()).filter(Boolean)));
  const kw = canonicalIngredient(s.keyword);
  const companion =
    segKey === "single"
      ? null
      : most(
          scoped.map((r) =>
            (r.functional_ingredients ?? []).map(canonicalIngredient).filter((i) => i && i !== kw && !i.includes(s.keyword))
          )
        );

  return {
    s,
    signal,
    baseAvg: t.baseAvg,
    recentAvg: t.recentAvg,
    recentN: t.recentN,
    supplyPct,
    driver: driver?.name ?? null,
    seg: segKey,
    shape,
    companion,
    tag,
  };
}

function ruleConcept(p: Pick): string {
  const parts = [
    p.tag ? `${p.tag}을 위한` : null,
    p.companion ? `${p.s.keyword}·${p.companion}` : p.s.keyword,
    p.seg === "single" ? "단일" : null,
    p.shape ? SHAPE_WORD[p.shape] ?? p.shape : null,
    "제품",
  ];
  return parts.filter(Boolean).join(" ").replace(/\s+/g, " ");
}

type Words = { concept: string; target: string | null; benefit: string | null; pitch: string | null };

async function phrase(picks: Pick[]): Promise<Words[] | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey });
  const facts = picks.map((p, i) => ({
    i,
    ingredient: p.s.keyword,
    segment: p.seg === "single" ? "단일 원료 제품" : p.seg === "complex" ? "복합 원료 제품" : "구분 없음",
    common_companion: p.companion,
    common_form: p.shape,
    common_function_claim: p.tag,
  }));
  const system = `건강기능식품 상품기획자가 바로 분석해 볼 제품 콘셉트를 한 줄씩 씁니다.
규칙:
- 주어진 원료(ingredient)를 반드시 그대로 넣습니다.
- segment가 단일 원료면 다른 기능성 원료를 더하지 않습니다. common_companion이 있을 때만 그 원료를 함께 씁니다.
- common_form, common_function_claim이 있으면 반영합니다. 없는 효능을 지어내지 않고, 식약처 기능성 표현을 넘는 말(치료, 예방 등)을 쓰지 않습니다.
- target은 그 기능성을 찾을 법한 고객을 12자 안팎으로 (예: "잠이 얕은 30~40대 직장인"). 확실하지 않으면 null.
- benefit은 고객이 얻는 것을 식약처 기능성 표현 범위에서 15자 안팎으로 (예: "근육·신경 기능 유지").
- pitch는 이 제품이 어떤 제품인지 상품기획자에게 설명하는 1~2문장, 70자 이내, "~예요/~이에요"로 끝나는 말투. 주어진 사실(원료, 단일/복합, 함께 쓰는 원료, 제형, 기능성)만으로 구성의 특징을 씁니다. 섭취 상황·가격·판매량·인기·효과 크기를 지어내지 않고, 효능은 식약처 기능성 표현("~에 도움을 줄 수 있음") 범위로만 씁니다.
- 함께 쓰는 원료가 같은 원료의 다른 표기(예: 단백질과 분리대두단백)면 하나만 씁니다.
- concept은 "[기능 또는 고객]을 위한 [원료] [함께 쓰는 원료가 있으면 '과/와 함께'] [제형]" 꼴의 28자 이내 명사구로 씁니다.
  좋은 예: "운동 수행을 돕는 크레아틴 단일 분말", "근육 이완을 위한 마그네슘·비타민B6 액상", "콜레스테롤 관리를 위한 분리대두단백 분말"
  나쁜 예: "마그네슘, 비타민B6 액상"(무엇을 위한 제품인지 없음), "단백질, 분리대두단백 분말"(원료 나열)
- 기능은 common_function_claim을 우선 쓰고, 없으면 원료의 대표 기능성을 식약처 표현 범위에서 씁니다.
- answer 도구로 제출합니다.`;
  try {
    const res = await client.messages.create({
      model: process.env.ANTHROPIC_FAST_MODEL ?? "claude-haiku-4-5",
      max_tokens: 1400,
      system,
      tools: [
        {
          name: "answer",
          description: "콘셉트 목록 제출",
          input_schema: {
            type: "object",
            properties: {
              items: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    i: { type: "integer" },
                    concept: { type: "string" },
                    target: { type: ["string", "null"] },
                    benefit: { type: ["string", "null"] },
                    pitch: { type: "string" },
                  },
                  required: ["i", "concept", "pitch"],
                },
              },
            },
            required: ["items"],
          },
        },
      ],
      tool_choice: { type: "tool", name: "answer" },
      messages: [{ role: "user", content: JSON.stringify(facts) }],
    });
    const block = res.content.find((c) => c.type === "tool_use");
    const items: any[] = block && block.type === "tool_use" ? ((block.input as any).items ?? []) : [];
    return picks.map((p, i) => {
      const it = items.find((x) => x?.i === i);
      const concept = typeof it?.concept === "string" ? it.concept.trim().slice(0, 40) : "";
      const flat = concept.replace(/\s/g, "");
      // 원료 이름(또는 함께 쓰는 원료)이 들어 있고, 무엇을 위한 제품인지가 드러나야 한다
      const named = flat.includes(p.s.keyword.replace(/\s/g, "")) || (!!p.companion && flat.includes(p.companion.replace(/\s/g, "")));
      const ok = concept && named && /위한|돕는|케어|관리|건강/.test(concept) && !/,/.test(concept);
      const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
      return {
        concept: ok ? concept : ruleConcept(p),
        target: ok ? str(it?.target, 24) : null,
        benefit: ok ? str(it?.benefit, 24) : p.tag,
        pitch: ok ? str(it?.pitch, 110) : null,
      };
    });
  } catch (e) {
    console.error("[suggestions] 문장 만들기 실패", e);
    return null;
  }
}

async function load(): Promise<Suggestion[]> {
  const signals = await getSignals();
  const candidates = signals
    .filter((s) => s.demandPct != null && s.demandPct >= -12)
    .filter((s) => s.hfRecent >= 1 || (s.hfPct ?? 0) < 0)
    .slice(0, 16);
  const order: Record<Suggestion["signal"], number> = { "수요·공급 동반 성장": 0, "수요가 공급보다 빠름": 1, "신고 급증": 2 };
  const products = await productsForMany(candidates.map((s) => s.keyword), currentWindow().baseFrom);
  const picks = candidates
    .map((s) => detail(s, products[s.keyword] ?? []))
    .filter((p): p is Pick => !!p)
    .sort((a, b) => order[a.signal] - order[b.signal] || (b.s.demandPct ?? 0) - (a.s.demandPct ?? 0))
    .slice(0, 4);
  if (picks.length === 0) return [];
  const ai = await phrase(picks);
  const words: Words[] = ai ?? picks.map((p) => ({ concept: ruleConcept(p), target: null, benefit: p.tag, pitch: null }));
  return picks.map((p, i) => {
    const { concept, target, benefit, pitch } = words[i];
    const d = p.s.demandPct ?? 0;
    const sp = p.supplyPct;
    const signalLabel =
      p.signal === "수요·공급 동반 성장"
        ? "검색·신고 함께 증가"
        : p.signal === "수요가 공급보다 빠름"
          ? (sp ?? 0) < 0
            ? "검색은 늘고 신고는 줄어듦"
            : "검색 증가, 신고는 그대로"
          : "신고 급증, 검색은 주춤";
    const format = [
      p.companion ? `${p.s.keyword} + ${p.companion}` : `${p.s.keyword}${p.seg === "single" ? " 단일" : ""}`,
      p.shape ? SHAPE_WORD[p.shape] ?? p.shape : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const segSentence =
      p.seg === "single"
        ? "늘어난 신고는 주로 이 원료 하나만 넣은 단일형이에요."
        : p.seg === "complex" && p.companion
          ? `늘어난 신고는 주로 ${p.companion}${eul(p.companion)} 함께 넣은 복합형이에요.`
          : "";
    const tail =
      p.signal === "수요가 공급보다 빠름" && (sp ?? 0) < 0
        ? "찾는 사람은 늘었는데 새 제품 신고는 줄어, 빈자리 후보예요."
        : p.signal === "신고 급증"
          ? "업계 신고가 먼저 늘고 검색은 따라오지 않아, 고객 반응 확인이 먼저예요."
          : "";
    const why = [
      `'${p.s.keyword}' 검색이 ${d > 0 ? "+" : ""}${d}%, 건강기능식품 신고가 월 ${f1(p.baseAvg)}건에서 ${f1(p.recentAvg)}건으로 ${p.recentAvg >= p.baseAvg ? "늘었어요" : "줄었어요"}.`,
      segSentence,
      tail,
    ]
      .filter(Boolean)
      .join(" ");
    // 분석 입력값: 콘셉트 이름에 대상을 붙여 범위를 정할 수 있게 한다
    const query = target && !concept.includes(target) ? `${concept} (대상: ${target})` : concept;
    const qs = new URLSearchParams({ q: query, focus: p.s.keyword });
    if (p.seg) qs.set("seg", p.seg);
    const basis = [
      `'${p.s.keyword}' 검색 ${d > 0 ? "+" : ""}${d}%`,
      `신고 월 ${f1(p.baseAvg)} → ${f1(p.recentAvg)}건${sp != null ? ` (${sp > 0 ? "+" : ""}${sp}%)` : ""}`,
      p.seg && p.driver ? `${p.driver} 주도` : null,
    ].filter(Boolean) as string[];
    return {
      keyword: p.s.keyword,
      concept,
      target,
      benefit,
      format,
      pitch,
      why,
      signal: p.signal,
      signalLabel,
      query: query.slice(0, 200),
      basis,
      seg: p.seg,
      href: `/analyze?${qs.toString()}`,
      source: ai ? "ai" : "rule",
    };
  });
}

/** 자료가 하루 한두 번 바뀌므로 6시간 캐시. 달이 바뀌면 새로 만든다. */
export function getSuggestions(): Promise<Suggestion[]> {
  return unstable_cache(load, ["suggestions-v8", currentWindow().to], { revalidate: 21600 })();
}

export function suggestionPeriod(): string {
  const w = currentWindow();
  return `최근 3개월(${w.recentLabel})을 그 전 12개월과 비교해`;
}
