import { unstable_cache } from "next/cache";
import { supabase } from "./supabase";
import { canonicalIngredient } from "./ingredient-names";

/* ───────── 수요(네이버 검색)·공급(건기식·일반식품 신고) 신호 ───────── */

export type SignalStatus = "opportunity" | "growing" | "overheated" | "cooling" | "steady";

export type Signal = {
  keyword: string;
  demandPct: number | null; // 최근 3개월 검색 지수 vs 그 전 12개월 평균
  hfRecent: number; // 건기식 신고, 최근 3개월 월평균 (건)
  hfPct: number | null;
  gfRecent: number; // 일반식품 신고, 최근 3개월 월평균 (건)
  gfPct: number | null;
  series: { m: string; v: number }[]; // 최근 24개월 검색 지수
  status: SignalStatus;
};

export const STATUS_LABEL: Record<SignalStatus, string> = {
  opportunity: "수요가 공급보다 빠름",
  growing: "수요·공급 동반 성장",
  overheated: "공급 과열 주의",
  cooling: "수요·공급 둔화",
  steady: "큰 변화 없음",
};

const pct = (recent: number | null, base: number | null, minBase: number) =>
  recent == null || base == null || base < minBase ? null : Math.round((recent / base - 1) * 100);

function classify(demand: number | null, supply: number | null): SignalStatus {
  if (demand == null) return "steady";
  const s = supply ?? 0;
  if (demand >= 10 && s < 10) return "opportunity";
  if (demand >= 10 && s >= 10) return "growing";
  if (demand <= -5 && s >= 20) return "overheated";
  if (demand <= -10 && s <= -10) return "cooling";
  return "steady";
}

async function loadSignals(): Promise<Signal[]> {
  const { data, error } = await supabase.from("ingredient_signals").select("*").order("sort_order");
  if (error) throw error;
  return (data ?? []).map((r: any) => {
    const n = (v: any) => (v == null ? null : Number(v));
    const hfR = n(r.hf_recent) ?? 0;
    const gfR = n(r.gf_recent) ?? 0;
    const supplyPct = pct(hfR + gfR, (n(r.hf_base) ?? 0) + (n(r.gf_base) ?? 0), 2);
    const demandPct = pct(n(r.demand_recent), n(r.demand_base), 2);
    return {
      keyword: r.keyword,
      demandPct,
      hfRecent: hfR,
      hfPct: pct(hfR, n(r.hf_base), 1),
      gfRecent: gfR,
      gfPct: pct(gfR, n(r.gf_base), 1),
      series: (r.demand_series ?? []).map((p: any) => ({ m: p.m, v: Number(p.v) })),
      status: classify(demandPct, supplyPct),
    };
  });
}

/** 하루 한두 번 바뀌는 자료라 1시간 캐시. 실패는 캐시하지 않는다. */
export const getSignals = unstable_cache(loadSignals, ["signals-v1"], { revalidate: 3600 });

const compact = (s: string) => s.toLowerCase().replace(/[\s()·\-_,.]/g, "");
const ALIASES: Record<string, string> = {
  프로바이오틱스: "유산균",
  콜라겐펩타이드: "콜라겐",
  "마리골드꽃추출물(루테인)": "루테인",
  "오메가3(EPA·DHA)": "오메가3",
  "밀크씨슬(실리마린)": "밀크씨슬",
  "헤마토코쿠스(아스타잔틴)": "아스타잔틴",
};

/** 분석 키워드·원료 이름과 관심 원료 목록을 이어 붙인다 */
export function matchSignals(signals: Signal[], terms: string[], limit = 4): Signal[] {
  const wanted = terms.map((t) => compact(ALIASES[t] ?? t)).filter((t) => t.length >= 2);
  const out: Signal[] = [];
  for (const s of signals) {
    const k = compact(s.keyword);
    if (wanted.some((w) => w === k || (k.length >= 2 && w.includes(k)) || (w.length >= 3 && k.includes(w)))) {
      out.push(s);
    }
    if (out.length >= limit) break;
  }
  return out;
}

/* ───────── 고시형 원료 기준 (I2710) ───────── */

export type Standard = { name: string; low: number | null; high: number | null; unit: string; memo: string | null };

async function loadStandards(): Promise<Record<string, Standard>> {
  const { data, error } = await supabase
    .from("ref_standards")
    .select("name, daily_low, daily_high, unit, memo");
  if (error) throw error;
  const map: Record<string, Standard> = {};
  for (const r of data ?? []) {
    if (!r.name) continue;
    const std: Standard = {
      name: r.name,
      low: r.daily_low == null ? null : Number(r.daily_low),
      high: r.daily_high == null ? null : Number(r.daily_high),
      unit: r.unit ?? "",
      memo: r.memo || null,
    };
    // 원료 구성표와 같은 규칙으로 이름을 묶어 둔다 (예: "EPA 및 DHA 함유 유지" → 오메가3)
    const key = compact(canonicalIngredient(r.name));
    if (!map[key]) map[key] = std;
  }
  return map;
}
export const getStandards = unstable_cache(loadStandards, ["standards-v2"], { revalidate: 86400 });

export function findStandard(map: Record<string, Standard>, ingredient: string): Standard | null {
  return map[compact(canonicalIngredient(ingredient))] ?? null;
}

export function formatStandard(raw: Standard): string | null {
  // 0.003~0.01mg 처럼 읽기 어려운 값은 μg 로 바꿔 보여 준다
  const small = raw.unit === "mg" && (raw.high ?? raw.low ?? 1) < 0.1;
  const s = small
    ? { ...raw, unit: "μg", low: raw.low == null ? null : raw.low * 1000, high: raw.high == null ? null : raw.high * 1000 }
    : raw;
  const fmt = (n: number) => n.toLocaleString("ko-KR", { maximumFractionDigits: 3 });
  if (s.low != null && s.high != null && s.high > 0 && Math.abs(s.high - s.low) > 1e-9) {
    return `1일 ${fmt(s.low)}~${fmt(s.high)}${s.unit}`;
  }
  if (s.low != null && s.low > 0) return `1일 ${fmt(s.low)}${s.unit}${s.high ? "" : " 이상"}`;
  return null;
}

/* ───────── 개별인정형 원료 (I-0040) ───────── */

export type Recognition = {
  recognition_no: string;
  recognized_on: string | null;
  company: string;
  material: string;
  function_text: string | null;
  daily_intake: string | null;
  products: number;
  products_12m: number;
  makers: number;
};

export const getTopRecognitions = unstable_cache(
  async (): Promise<Recognition[]> => {
    const { data, error } = await supabase
      .from("recognition_usage")
      .select("*")
      .order("products_12m", { ascending: false })
      .limit(8);
    if (error) throw error;
    return (data ?? []) as Recognition[];
  },
  ["top-recognitions-v1"],
  { revalidate: 3600 }
);

export async function getRecognitions(nos: string[]): Promise<Recognition[]> {
  if (nos.length === 0) return [];
  const { data, error } = await supabase.from("recognition_usage").select("*").in("recognition_no", nos.slice(0, 30));
  if (error) throw error;
  return (data ?? []) as Recognition[];
}
