import { unstable_cache } from "next/cache";
import { supabase } from "./supabase";
import { canonicalIngredient } from "./ingredient-names";

/**
 * 시장 동향 첫 화면: "이번 달 살펴볼 변화 3개".
 * 관심 원료의 건강기능식품 신고(최근 3개월 vs 그 전 12개월 월평균)와 검색 추이를 비교해 고르고,
 * 변화가 어느 제품군(단일형·복합형, 제형)에서 나왔는지 나눈 뒤, 기획자가 다음에 조사할 질문을 붙인다.
 */

export type Window = { baseFrom: string; recentFrom: string; to: string; recentLabel: string; baseLabel: string };

export type SegmentStat = { name: string; recentAvg: number; baseAvg: number; delta: number; recentN: number };

export type Change = {
  keyword: string;
  window: Window;
  recentN: number; // 최근 3개월 신고 합계
  recentAvg: number;
  baseAvg: number;
  delta: number; // 월평균 변화(건)
  pct: number | null;
  demandPct: number | null;
  segments: SegmentStat[]; // 단일형·복합형
  shapes: SegmentStat[];
  driver: SegmentStat | null;
  topCompanion: { name: string; n: number } | null;
  question: string;
  href: string;
};

const ym = (d: Date) => d.toISOString().slice(0, 7);
function monthShift(base: string, n: number) {
  const [y, m] = base.split("-").map(Number);
  return ym(new Date(Date.UTC(y, m - 1 + n, 1)));
}
const dot = (s: string) => s.replace("-", ".");

export function currentWindow(): Window {
  const nowYm = ym(new Date(Date.now() + 9 * 3600_000));
  const last = monthShift(nowYm, -1); // 지난달(완결 월)
  const recentFrom = monthShift(last, -2);
  const baseFrom = monthShift(last, -14);
  return {
    baseFrom: `${baseFrom}-01`,
    recentFrom: `${recentFrom}-01`,
    to: `${last}-01`,
    recentLabel: `${dot(recentFrom)}~${dot(last)}`,
    baseLabel: `${dot(baseFrom)}~${dot(monthShift(recentFrom, -1))}`,
  };
}

export type Row = {
  id: number;
  product_name: string;
  manufacturer: string | null;
  registered_at: string;
  functional_ingredients: string[] | null;
  functionality: string | null;
  product_shape: string | null;
  api_listed: boolean | null;
  recognition_nos: string[] | null;
};

/** 여러 원료의 제품 목록을 조회 한 번으로 읽는다 (미리 계산한 ingredient_products 사용) */
export async function productsForMany(keywords: string[], from: string): Promise<Record<string, Row[]>> {
  if (keywords.length === 0) return {};
  const { data, error } = await supabase.rpc("products_with_keywords", { p_keywords: keywords, p_from: from });
  if (error) throw error;
  return (data ?? {}) as Record<string, Row[]>;
}

export async function productsFor(keyword: string, from: string): Promise<Row[]> {
  return (await productsForMany([keyword], from))[keyword] ?? [];
}

export function segmentize(rows: Row[], w: Window, keyword: string) {
  const recentMonths = 3;
  const baseMonths = 12;
  const inRecent = (r: Row) => r.registered_at.slice(0, 7) >= w.recentFrom.slice(0, 7) && r.registered_at.slice(0, 7) <= w.to.slice(0, 7);
  const inBase = (r: Row) => r.registered_at.slice(0, 7) >= w.baseFrom.slice(0, 7) && r.registered_at.slice(0, 7) < w.recentFrom.slice(0, 7);
  const kind = (r: Row) => ((r.functional_ingredients ?? []).length <= 1 ? "단일형" : "복합형");
  const stat = (name: string, f: (r: Row) => boolean): SegmentStat => {
    const recentN = rows.filter((r) => inRecent(r) && f(r)).length;
    const baseN = rows.filter((r) => inBase(r) && f(r)).length;
    const recentAvg = recentN / recentMonths;
    const baseAvg = baseN / baseMonths;
    return { name, recentAvg, baseAvg, delta: recentAvg - baseAvg, recentN };
  };
  const segments = ["단일형", "복합형"].map((s) => stat(s, (r) => kind(r) === s));
  const shapeNames = [...new Set(rows.map((r) => r.product_shape ?? "미상"))];
  const shapes = shapeNames
    .map((s) => stat(s, (r) => (r.product_shape ?? "미상") === s))
    .filter((s) => s.recentN > 0 || s.baseAvg > 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 4);
  const total = stat("전체", () => true);
  const driver = [...segments].sort((a, b) => (total.delta >= 0 ? b.delta - a.delta : a.delta - b.delta))[0] ?? null;

  // 최근 복합형에서 함께 쓴 원료
  const kwCanon = canonicalIngredient(keyword);
  const comp = new Map<string, number>();
  for (const r of rows.filter((r) => inRecent(r) && kind(r) === "복합형")) {
    for (const i of new Set((r.functional_ingredients ?? []).map(canonicalIngredient))) {
      if (!i || i === kwCanon || i.includes(keyword)) continue;
      comp.set(i, (comp.get(i) ?? 0) + 1);
    }
  }
  const top = [...comp.entries()].sort((a, b) => b[1] - a[1])[0];
  return { total, segments, shapes, driver, topCompanion: top ? { name: top[0], n: top[1] } : null, inRecent, kind };
}

function question(c: Omit<Change, "question" | "href">): string {
  const single = c.segments.find((s) => s.name === "단일형");
  const complex = c.segments.find((s) => s.name === "복합형");
  if (c.delta < 0) {
    return c.demandPct != null && c.demandPct > 0
      ? `검색 관심은 ${c.demandPct}% 늘었는데 신고는 줄었어요. 기존 제품으로 수요가 충분히 채워지는지, 새 제품이 비어 있는 자리인지 시판 상품 수와 판매 반응을 확인할 차례예요.`
      : `신고와 검색이 함께 줄고 있어요. 감소가 일시적인지 보려면 다음 분기 신고 추이를 지켜보고, 기존 제품의 판매 반응을 먼저 확인해 보세요.`;
  }
  if (c.driver?.name === "단일형") {
    const complexNote =
      complex && complex.delta <= 0.3
        ? " 복합형은 늘지 않아, 보조 성분을 더하는 방향은 아직 근거가 약해요."
        : "";
    return `증가는 단일형(월 ${single?.baseAvg.toFixed(1)}→${single?.recentAvg.toFixed(1)}건)에서 나왔어요. 단일형끼리 함량·제형·판매가 중 무엇으로 경쟁하는지 최근 제품의 표시량과 시판가를 비교해 볼 차례예요.${complexNote}`;
  }
  return `증가는 복합형(월 ${complex?.baseAvg.toFixed(1)}→${complex?.recentAvg.toFixed(1)}건)에서 나왔어요.${
    c.topCompanion ? ` 최근 가장 많이 함께 쓴 원료는 ${c.topCompanion.name}(${c.topCompanion.n}건)이에요.` : ""
  } 이 조합이 실제로 팔리는지 판매 순위와 리뷰로 확인할 차례예요.`;
}

async function loadChanges(): Promise<Change[]> {
  const w = currentWindow();
  const { data, error } = await supabase.from("ingredient_signals").select("keyword, demand_recent, demand_base, hf_recent, hf_base");
  if (error) throw error;
  const rows = (data ?? [])
    .map((r: any) => {
      const recent = Number(r.hf_recent ?? 0);
      const base = Number(r.hf_base ?? 0);
      const dr = r.demand_recent == null ? null : Number(r.demand_recent);
      const db = r.demand_base == null ? null : Number(r.demand_base);
      return {
        keyword: r.keyword as string,
        recent,
        base,
        delta: recent - base,
        pct: base >= 1 ? Math.round((recent / base - 1) * 100) : null,
        demandPct: dr != null && db != null && db >= 2 ? Math.round((dr / db - 1) * 100) : null,
      };
    })
    .filter((r) => Math.max(r.recent, r.base) >= 3);
  const ups = rows.filter((r) => r.delta > 0 && (r.pct ?? 0) >= 25).sort((a, b) => b.delta - a.delta);
  const downs = rows.filter((r) => r.delta < 0 && (r.pct ?? 0) <= -20).sort((a, b) => a.delta - b.delta);

  // 후보를 실제 제품 목록으로 다시 세어, 같은 방향·크기로 확인된 것만 고른다
  const upTop = ups.slice(0, 5);
  const downTop = downs.slice(0, 3);
  const byKeyword = await productsForMany([...upTop, ...downTop].map((p) => p.keyword), w.baseFrom);
  const build = (p: (typeof rows)[number]): Change | null => {
    const products = (byKeyword[p.keyword] ?? []).filter((r) => r.api_listed !== false && !/수출/.test(r.product_name));
    const seg = segmentize(products, w, p.keyword);
    const pct = seg.total.baseAvg >= 1 ? Math.round((seg.total.recentAvg / seg.total.baseAvg - 1) * 100) : null;
    const base: Omit<Change, "question" | "href"> = {
      keyword: p.keyword,
      window: w,
      recentN: seg.total.recentN,
      recentAvg: seg.total.recentAvg,
      baseAvg: seg.total.baseAvg,
      delta: seg.total.delta,
      pct,
      demandPct: p.demandPct,
      segments: seg.segments,
      shapes: seg.shapes,
      driver: seg.driver,
      topCompanion: seg.topCompanion,
    };
    return {
      ...base,
      question: question(base),
      href: `/trends/${encodeURIComponent(p.keyword)}?from=${w.baseFrom}&recent=${w.recentFrom}&to=${w.to}`,
    };
  };
  const upOk = (c: Change | null) => !!c && c.delta >= 1 && (c.pct == null || c.pct >= 25);
  const downOk = (c: Change | null) => !!c && c.delta <= -1 && c.pct != null && c.pct <= -20;
  const upC = upTop.map(build).filter(upOk) as Change[];
  const downC = downTop.map(build).filter(downOk) as Change[];
  const out = [...upC.slice(0, downC.length ? 2 : 3), ...downC.slice(0, 1)];
  if (out.length < 3) out.push(...upC.slice(out.filter((c) => c.delta > 0).length, out.filter((c) => c.delta > 0).length + 3 - out.length));
  return out;
}

export const getChanges = unstable_cache(loadChanges, ["changes-v3"], { revalidate: 3600 });
