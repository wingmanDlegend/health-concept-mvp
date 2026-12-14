import { unstable_cache } from "next/cache";
import { supabase } from "./supabase";
import { canonicalIngredient } from "./ingredient-names";
import type { Scope } from "./scope";
import { getStandards, findStandard, formatStandard, type Standard } from "./market";

/* ───────── 타입 ───────── */

export type Product = {
  id: number;
  report_number: string;
  product_name: string;
  manufacturer: string | null;
  registered_at: string | null;
  functionality: string | null;
  functionality_details: string | null;
  functional_ingredients: string[] | null;
  indicator_ingredients: string | null;
  ingredient_dosages: { ingredient?: string; amount?: string; per_serving?: string; range?: string }[] | null;
  recognition_nos: string[] | null;
  api_listed: boolean | null;
  product_shape: string | null;
};

export type Ratio = { n: number; of: number };

export type IngredientLift = {
  name: string;
  inGroup: Ratio; // 직접 경쟁군 중 사용 제품
  market: Ratio; // 시장 전체(목록 등재·국내) 중 사용 제품
  lift: number;
};

export type PairLift = { a: string; b: string; inGroup: Ratio; expectedRatio: number };

export type ProductCard = {
  id: number;
  reportNumber: string;
  name: string;
  manufacturer: string | null;
  registeredAt: string | null;
  shape: string | null;
  ingredients: string[];
  functionTags: string[];
  recognitionNos: string[];
  status: ("수출용 표기" | "식약처 목록에서 빠짐" | "판매 미확인")[];
};

export type SpecRow = {
  name: string;
  used: Ratio;
  dosage: string | null; // 기준규격 표시량 중 가장 흔한 값
  dosageN: number; // 표시량을 확인한 제품 수
  standard: string | null; // 식약처 고시 1일 기준
  position: string | null; // 표시량이 기준 범위의 어디쯤인지
};

export type Concept = {
  id: string;
  signature: string; // 핵심 원료 (분류 기준)
  variant: "all" | "single" | "complex"; // 단일형·복합형 구분이 기준일 때
  shape: string | null; // 제형으로 나눈 경우
  label: string; // 사실 기반 이름 (예: "회화나무열매추출물 중심")
  size: Ratio; // 직접 경쟁군 중 이 콘셉트 제품
  basis: string[]; // 분류 근거 (사실)
  companions: { name: string; used: Ratio }[];
  forms: { name: string; used: Ratio }[];
  functionTags: { name: string; used: Ratio }[];
  singleShare: Ratio;
  supply: { last12: number; prev12: number; trend: "증가" | "유지" | "감소"; series: { m: string; v: number }[] };
  // 시장 규모 대리 지표 (판매액 자료가 없어 신고·제조사·검색으로 본다)
  scale: {
    shareOfAllLast12: number | null; // 최근 12개월 전체 건기식 신고 중 이 방향 비중
    makersLast12: number; // 최근 12개월 이 방향 제품을 신고한 제조사 수
    topMakerShare: number | null; // 최근 12개월 신고 중 상위 3개 제조사 비중
    topMakers: { name: string; n: number }[];
  };
  demand: DemandSignal | null;
  representative: ProductCard;
  competitor: CompetitorPick;
  spec: SpecRow[];
  recognitions: { no: string; used: number; company: string | null; material: string | null }[];
  differentiation: string[]; // 사실 기반 차별화 후보
  evidence: "높음" | "중간" | "낮음";
  evidenceWhy: string[];
  products: ProductCard[];
};

export type CompetitorPick = {
  product: ProductCard;
  retail: RetailRow[]; // 판매 확인 상품 (없으면 빈 배열 → '비교할 신고 품목')
  sameCustomerWhy: string[];
  strengths: string[];
};

export type RetailRow = {
  brand: string | null;
  product_name: string;
  seller: string | null;
  url: string | null;
  checked_on: string;
  price_krw: number | null;
  pack_days: number | null;
  daily_cost_krw: number | null;
  form: string | null;
  servings_per_day: number | null;
  headline: string | null;
};

export type DemandSignal = {
  kind: "concept" | "ingredient-general";
  keywords: string[];
  recent: number; // 최근 3개월 평균(상대값)
  base: number; // 그 전 12개월 평균
  pct: number | null;
  trend: "증가" | "유지" | "감소" | "관측 부족";
  series: { m: string; v: number }[];
  scaleVsAnchor: number | null; // 최근 3개월 검색량이 '비타민' 검색량의 몇 %인지
  anchor: string;
};

export type Decision = {
  conceptId: string;
  rank: number;
  next: "시제품 개발 검토" | "고객 반응 검증" | "경쟁 조사 우선";
  axes: { supply: string; demand: string; purchase: "미확인" };
  facts: string[];
};

export type Analysis = {
  scope: Scope;
  marketLast12: number | null; // 최근 12개월 전체 건기식 신고 수 (식약처 목록 등재)
  period: { from: string | null; latestMonth: string };
  counts: {
    searchResults: number; // 탐색어까지 넓게 걸린 제품 수
    retrieved: number; // 경쟁군 후보로 불러온 수
    direct: number; // 직접 경쟁군
    sample: number; // 원료 분석 표본 (= 직접 경쟁군, 상한 적용 시 최근 순)
    capped: boolean;
  };
  excluded: { reason: string; n: number; examples: string[] }[];
  officialClaims: { text: string; n: number; of: number }[]; // 제품에서 확인된 기능성 원문
  userPhraseFound: Ratio | null; // 사용자 표현이 기능성 원문에 나오는 제품 수
  characteristic: IngredientLift[];
  pairs: PairLift[];
  concepts: Concept[];
  unclassified: number;
  decisions: Decision[];
  dataGaps: { data: string; decision: string }[];
};

/* ───────── 기준값 ───────── */

const BASIC = /^(비타민|나이아신|엽산|비오틴|판토텐산|아연|철|칼슘|마그네슘|셀레늄|구리|망간|크롬|몰리브덴|요오드|칼륨|베타카로틴)/;
const MALE_MARK = /남성|남자|맨즈|for ?men|옴므|포맨|\bMEN\b/i;
const FEMALE_MARK = /여성|우먼|레이디|she\b|맘\b|임산부/i;
const COLS =
  "id,report_number,product_name,manufacturer,registered_at,functionality,functionality_details,functional_ingredients,indicator_ingredients,ingredient_dosages,recognition_nos,api_listed,product_shape";
const MAX_RETRIEVE = 2500;

/** 시장 전체 원료 사용 수 (원재료명 → 대표 이름으로 묶어 합산; 같은 제품의 표기 중복은 드물어 근사로 둔다) */
const getBaseline = unstable_cache(
  async () => {
    const out: Record<string, number> = {};
    let total = 0;
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await supabase.from("market_baseline").select("name,products,total").range(from, from + 999);
      if (error) throw error;
      for (const r of data ?? []) {
        const c = canonicalIngredient(r.name);
        if (c) out[c] = (out[c] ?? 0) + r.products;
        total = r.total;
      }
      if (!data || data.length < 1000) break;
    }
    return { counts: out, total };
  },
  ["market-baseline-v2"],
  { revalidate: 21600 }
);

const SHAPE_MARKET: Record<string, number> = { 정: 0.29, 캡슐: 0.26, 분말: 0.21, 액상: 0.12, 젤리: 0.03, 환: 0.02 };

/** 최근 12개월(지난달까지) 전체 건기식 신고 수: 방향별 비중의 분모 */
const getMarketLast12 = unstable_cache(
  async (): Promise<number | null> => {
    const nowYm = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
    const [y, m] = nowYm.split("-").map(Number);
    const end = `${nowYm}-01`;
    const start = new Date(Date.UTC(y, m - 13, 1)).toISOString().slice(0, 10);
    const { count, error } = await supabase
      .from("health_foods")
      .select("id", { count: "exact", head: true })
      .gte("registered_at", start)
      .lt("registered_at", end)
      .neq("api_listed", false);
    if (error) throw error;
    return count ?? null;
  },
  ["market-last12-v1"],
  { revalidate: 21600 }
);

/* ───────── 도우미 ───────── */

const tagsOf = (p: Product) => (p.functionality ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const ingredientsOf = (p: Product): string[] => {
  const raw = p.functional_ingredients?.length ? p.functional_ingredients : (p.indicator_ingredients ?? "").split(",");
  return [...new Set(raw.map((x) => canonicalIngredient(x)).filter(Boolean))];
};
const isExport = (p: Product) => /수출/.test(p.product_name ?? "");
const monthKey = (d: string | null) => (d ? d.slice(0, 7) : "");
const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const pctText = (r: Ratio) => `${r.n.toLocaleString("ko-KR")}/${r.of.toLocaleString("ko-KR")}개 (${r.of ? Math.round((r.n / r.of) * 100) : 0}%)`;

function card(p: Product): ProductCard {
  const status: ProductCard["status"] = [];
  if (isExport(p)) status.push("수출용 표기");
  if (p.api_listed === false) status.push("식약처 목록에서 빠짐");
  status.push("판매 미확인");
  return {
    id: p.id,
    reportNumber: p.report_number,
    name: p.product_name,
    manufacturer: p.manufacturer,
    registeredAt: p.registered_at,
    shape: p.product_shape,
    ingredients: ingredientsOf(p),
    functionTags: tagsOf(p),
    recognitionNos: p.recognition_nos ?? [],
    status,
  };
}

/** 원료 이름을 검색어용으로 줄인다: "회화나무열매추출물" → "회화나무" */
export function shortName(name: string): string {
  const paren = name.match(/^(.+?)\((.+)\)$/);
  if (paren && /추출물$|헤마토코쿠스/.test(paren[1])) return paren[2].split("·")[0];
  let s = name.replace(/\(.*?\)/g, "").replace(/\s+/g, "");
  for (let i = 0; i < 3; i++) s = s.replace(/(등복합추출물|복합추출물|추출물|농축액|분말|함유유지|열매|주정|건조물|가수분해물|복합물)$/, "");
  return s.trim() || name;
}

/* ───────── 1. 경쟁군 후보 불러오기 ───────── */

async function fetchPaged(build: (from: number, to: number) => any, cap: number): Promise<Product[]> {
  const out: Product[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await build(from, Math.min(from + 999, cap - 1));
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const esc = (s: string) => s.replace(/[%,()]/g, " ").trim();

async function retrieve(scope: Scope, fromDate: string | null): Promise<Product[]> {
  const ors: string[] = [];
  if (scope.ingredientFocus.length > 0) {
    for (const f of scope.ingredientFocus) {
      const k = esc(shortName(f));
      if (k.length >= 2) ors.push(`search_text.ilike.%${k}%`);
    }
  } else {
    for (const t of scope.need.functionTags) ors.push(`functionality.ilike.%${esc(t)}%`);
    for (const t of scope.definingTerms) if (esc(t).length >= 3) ors.push(`search_text.ilike.%${esc(t)}%`);
  }
  if (ors.length === 0) return [];
  // 1단계: 가벼운 id 목록만 최근 순으로 (무거운 글 컬럼을 정렬에 끌고 가지 않게)
  const idRows = await fetchPaged((from, to) => {
    let q = supabase.from("health_foods").select("id").or(ors.join(","));
    if (fromDate) q = q.gte("registered_at", fromDate);
    return q.order("registered_at", { ascending: false, nullsFirst: false }).range(from, to);
  }, MAX_RETRIEVE);
  const ids = (idRows as unknown as { id: number }[]).map((r) => r.id);
  // 2단계: 상세는 id로 나눠 가져온다
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += 250) chunks.push(ids.slice(i, i + 250));
  const parts = await Promise.all(
    chunks.map(async (c) => {
      const { data, error } = await supabase.from("health_foods").select(COLS).in("id", c);
      if (error) throw error;
      return (data ?? []) as unknown as Product[];
    })
  );
  const order = new Map(ids.map((id, i) => [id, i]));
  return parts.flat().sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
}

async function countSearchResults(scope: Scope): Promise<number> {
  const terms = [...scope.need.functionTags, ...scope.definingTerms, ...scope.ingredientFocus, ...scope.exploreKeywords]
    .map((t) => esc(shortName(t)))
    // 두 글자 이하 낱말은 색인을 쓰지 못해 전체를 훑게 되므로 넓은 검색 수에서 뺀다
    .filter((t) => t.length >= 3)
    .slice(0, 10);
  if (terms.length === 0) return 0;
  const { count } = await supabase
    .from("health_foods")
    .select("id", { count: "exact", head: true })
    .or(terms.map((t) => `search_text.ilike.%${t}%`).join(","));
  return count ?? 0;
}

/* ───────── 2. 직접 경쟁군 판정 ───────── */

/** "direct": 직접 경쟁, "broad": 여러 기능성 중 하나로만 표시, "none": 해당 없음 */
function membership(scope: Scope, p: Product): "direct" | "broad" | "none" {
  const ings = ingredientsOf(p).join(",") + "," + (p.indicator_ingredients ?? "");
  if (scope.ingredientFocus.length > 0) {
    return scope.ingredientFocus.some((f) => ings.includes(shortName(f))) ? "direct" : "none";
  }
  const tags = tagsOf(p);
  const name = p.product_name ?? "";
  const nameHit = [...scope.definingTerms, ...(scope.target.label ? scope.target.label.split(/\s+/) : [])].some(
    (t) => t.length >= 2 && name.includes(t)
  );
  if (scope.need.functionTags.some((t) => tags.includes(t))) {
    // 기능성을 서너 가지 이상 한꺼번에 표시한 제품(예: 홍삼 고시형 6~7가지)은 이 고객만 겨냥한 제품이 아니다
    return tags.length <= 3 || nameHit ? "direct" : "broad";
  }
  const text = `${name} ${p.functionality_details ?? ""}`;
  return scope.definingTerms.some((t) => t.length >= 2 && text.includes(t)) ? "direct" : "none";
}

function genderConflict(scope: Scope, p: Product): boolean {
  const tags = tagsOf(p);
  if (scope.target.gender === "female") {
    return MALE_MARK.test(p.product_name ?? "") || tags.includes("갱년기 남성") || tags.includes("전립선");
  }
  if (scope.target.gender === "male") {
    return FEMALE_MARK.test(p.product_name ?? "") || tags.some((t) => ["갱년기 여성", "월경 전 상태", "질 건강"].includes(t));
  }
  return false;
}

/* ───────── 3. 분석 ───────── */

export async function analyzeIdea(
  scope: Scope,
  opts: { fromDate?: string | null; segment?: "single" | "complex" | null } = {}
): Promise<Analysis> {
  const [retrieved, searchResults, baseline, standards, marketLast12] = await Promise.all([
    retrieve(scope, opts.fromDate ?? null),
    countSearchResults(scope).catch(() => 0),
    getBaseline(),
    getStandards().catch(() => ({} as Record<string, Standard>)),
    getMarketLast12().catch(() => null),
  ]);

  const exGender: Product[] = [];
  const exExport: Product[] = [];
  const exUnlisted: Product[] = [];
  const exSegment: Product[] = [];
  const exBroad: Product[] = [];
  const direct: Product[] = [];
  let notMember = 0;
  for (const p of retrieved) {
    const m = membership(scope, p);
    if (m === "none") {
      notMember++;
      continue;
    }
    if (m === "broad" && !genderConflict(scope, p) && !isExport(p) && p.api_listed !== false) {
      exBroad.push(p);
      continue;
    }
    if (genderConflict(scope, p)) exGender.push(p);
    else if (isExport(p)) exExport.push(p);
    else if (p.api_listed === false) exUnlisted.push(p);
    else if (opts.segment && (ingredientsOf(p).length === 1) !== (opts.segment === "single")) exSegment.push(p);
    else direct.push(p);
  }

  // 같은 제품의 국가·포장 변형(예: "○○(태국)", "○○(대만)")은 하나로 센다
  const seenVariant = new Map<string, Product>();
  const exVariant: Product[] = [];
  for (const p of [...direct]) {
    const key = `${(p.product_name ?? "").replace(/\(.*?\)|\[.*?\]/g, "").replace(/\s+/g, "").toLowerCase()}|${(p.manufacturer ?? "").replace(/\(주\)|주식회사|\s/g, "").slice(0, 4)}`;
    if (seenVariant.has(key)) exVariant.push(p);
    else seenVariant.set(key, p);
  }
  if (exVariant.length) {
    const drop = new Set(exVariant.map((p) => p.id));
    for (let i = direct.length - 1; i >= 0; i--) if (drop.has(direct[i].id)) direct.splice(i, 1);
  }
  const N = direct.length;
  const latestMonth = direct.reduce((a, p) => (monthKey(p.registered_at) > a ? monthKey(p.registered_at) : a), "");
  // 최근 완결 월: 이번 달은 아직 다 들어오지 않았으므로 그 전 달까지로 센다
  const nowYm = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
  const lastComplete = addMonths(nowYm, -1);

  // 원료 집계
  const ingSets = new Map<number, string[]>();
  const count = new Map<string, number>();
  for (const p of direct) {
    const s = ingredientsOf(p);
    ingSets.set(p.id, s);
    for (const i of s) count.set(i, (count.get(i) ?? 0) + 1);
  }
  const T = baseline.total || 1;
  const liftOf = (name: string, n: number) => {
    const m = baseline.counts[name] ?? 0;
    return { market: { n: m, of: T }, lift: N ? n / N / Math.max(m / T, 1 / T) : 0 };
  };
  const allLifts: IngredientLift[] = [...count.entries()]
    .map(([name, n]) => ({ name, inGroup: { n, of: N }, ...liftOf(name, n) }))
    .sort((a, b) => b.inGroup.n - a.inGroup.n);
  const characteristic = allLifts
    .filter((x) => x.inGroup.n >= Math.max(3, N * 0.05) && x.lift >= 2)
    .sort((a, b) => b.lift * Math.sqrt(b.inGroup.n) - a.lift * Math.sqrt(a.inGroup.n))
    .slice(0, 8);

  // 조합: 상위 원료끼리, 시장에서 각각 쓰이는 비율로 기대되는 값과 비교
  const top = allLifts.slice(0, 12).map((x) => x.name);
  const pairs: PairLift[] = [];
  for (let i = 0; i < top.length; i++)
    for (let j = i + 1; j < top.length; j++) {
      const a = top[i];
      const b = top[j];
      let n = 0;
      for (const s of ingSets.values()) if (s.includes(a) && s.includes(b)) n++;
      if (n < Math.max(3, N * 0.05)) continue;
      // 이 시장 안에서 두 원료가 서로 상관없이 쓰일 때 기대되는 동시 사용 수와 비교
      const expected = N * ((count.get(a) ?? 0) / N) * ((count.get(b) ?? 0) / N);
      pairs.push({ a, b, inGroup: { n, of: N }, expectedRatio: expected > 0 ? Math.round((n / expected) * 10) / 10 : 0 });
    }
  pairs.sort((x, y) => y.expectedRatio * Math.sqrt(y.inGroup.n) - x.expectedRatio * Math.sqrt(x.inGroup.n));

  // 기능성 원문(식약처 표현)과 사용자 표현
  const claimCount = new Map<string, number>();
  const claimText = new Map<string, string>();
  const tagRes = scope.need.functionTags;
  for (const p of direct) {
    const seen = new Set<string>();
    for (const c of (p.functionality_details ?? "").split(/[\[\]\n\r①-⑳]|\(\d{1,2}\)/)) {
      const t = c
        .split(/\s*:\s*|\s*\(영문\)/)[0]
        .replace(/\s+/g, " ")
        .replace(/^[\s\d.)-]+/, "")
        .replace(/^\((국문|[가-하])\)\s*/, "")
        .replace(/\s*\((생리활성기능|기능성)[^)]*\)\s*$/, "")
        .replace(/[.。\s]+$/, "")
        .trim();
      // 영양소 기능성은 "~에 필요"로 끝난다 (예: 신경과 근육 기능 유지에 필요)
      if (t.length < 8 || t.length > 70 || !/도움|개선|감소|증진|필요/.test(t)) continue;
      // 원료 기준 분석이면 그 원료 제품의 기능성 원문을 그대로 보여 준다
      if (!scope.ingredientFocus.length && tagRes.length && !tagRes.some((tag) => tag.split(" ").every((w) => t.includes(w)))) continue;
      const key = t.replace(/\s|의/g, "");
      if (seen.has(key)) continue;
      seen.add(key);
      if (!claimText.has(key)) claimText.set(key, t);
      claimCount.set(key, (claimCount.get(key) ?? 0) + 1);
    }
  }
  const officialClaims = [...claimCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key, n]) => ({ text: claimText.get(key) ?? key, n, of: N }));
  const phrase = scope.need.userPhrase?.replace(/\s/g, "");
  const userPhraseFound =
    phrase && phrase.length >= 2
      ? { n: direct.filter((p) => (p.functionality_details ?? "").replace(/\s/g, "").includes(phrase)).length, of: N }
      : null;

  // 콘셉트
  const focusNames = scope.ingredientFocus.map((f) => canonicalIngredient(f));
  const { concepts, unclassified } = buildConcepts(direct, ingSets, allLifts, focusNames, N, lastComplete, scope, standards, exSegment);

  const excluded = [
    {
      reason: `기능성 여러 가지 중 하나로만 '${scope.need.functionTags.join(", ")}'를 표시한 제품${topIngredientNote(exBroad)}`,
      list: exBroad,
    },
    { reason: "성별이 맞지 않는 제품 (남성·여성 전용 표기나 기능성)", list: exGender },
    { reason: "수출용 표기 제품", list: exExport },
    { reason: "같은 제품의 국가·포장 변형 (하나로 셈)", list: exVariant },
    { reason: "식약처 목록에서 빠진 제품 (생산 중단·철회 추정)", list: exUnlisted },
    { reason: opts.segment === "single" ? "복합형 제품 (단일형만 보기)" : "단일형 제품 (복합형만 보기)", list: exSegment },
  ]
    .filter((x) => x.list.length > 0)
    .map((x) => ({ reason: x.reason, n: x.list.length, examples: x.list.slice(0, 3).map((p) => p.product_name) }));

  for (const c of concepts) {
    c.scale.shareOfAllLast12 = marketLast12 ? c.supply.last12 / marketLast12 : null;
  }

  return {
    scope,
    marketLast12,
    period: { from: opts.fromDate ?? null, latestMonth },
    counts: {
      // 넓은 검색 수를 세지 못했거나(시간 초과) 더 작게 나오면 불러온 후보 수를 쓴다
      searchResults: Math.max(searchResults, retrieved.length),
      retrieved: retrieved.length - notMember,
      direct: N,
      sample: N,
      capped: retrieved.length >= MAX_RETRIEVE,
    },
    excluded,
    officialClaims,
    userPhraseFound,
    characteristic,
    pairs: pairs.slice(0, 5),
    concepts,
    unclassified,
    decisions: [],
    dataGaps: DATA_GAPS,
  };
}

function topIngredientNote(list: Product[]): string {
  if (list.length < 5) return "";
  const m = new Map<string, number>();
  for (const p of list) for (const i of ingredientsOf(p)) m.set(i, (m.get(i) ?? 0) + 1);
  const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
  return top && top[1] / list.length >= 0.5 ? ` (대부분 ${top[0]})` : "";
}

export const DATA_GAPS = [
  {
    data: "시판 상품 (판매 브랜드·판매처·판매가·구성 일수·전면 메시지)",
    decision: "'비교할 신고 품목'을 실제 직접 경쟁 상품으로 확정하고, 목표 가격대와 1일 비용 비교의 근거가 됩니다.",
  },
  {
    data: "구매 반응 (판매량 순위·리뷰 수·평점 추이)",
    decision: "'구매 성과가 확인된 콘셉트' 축을 채워 우선순위를 '고객 반응 검증'에서 '시제품 개발'로 올릴지 판단합니다. 과거 추천 기준의 사후 검증도 이 자료가 있어야 가능합니다.",
  },
  {
    data: "유통바코드(식약처 I2570) 연결",
    decision: "신고 품목이 실제 국내 유통 단계까지 갔는지 확인해 '판매 미확인' 표시를 줄입니다.",
  },
];

/* ───────── 콘셉트 ───────── */

function buildConcepts(
  direct: Product[],
  ingSets: Map<number, string[]>,
  lifts: IngredientLift[],
  focus: string[],
  N: number,
  lastComplete: string,
  scope: Scope,
  standards: Record<string, Standard>,
  segmentPool: Product[]
): { concepts: Concept[]; unclassified: number } {
  if (N === 0) return { concepts: [], unclassified: 0 };
  const minSize = Math.max(5, Math.ceil(N * 0.05));
  const groups: { signature: string; variant: Concept["variant"]; shape?: string; members: Product[] }[] = [];

  const candidates = lifts
    .filter((x) => x.inGroup.n >= minSize && (!BASIC.test(x.name) || focus.includes(x.name)))
    .filter((x) => focus.includes(x.name) || x.lift >= 1.5 || x.inGroup.n / N >= 0.2)
    .slice(0, 10);

  const dominant = candidates.find((c) => c.inGroup.n / N >= 0.7) ?? (focus.length ? candidates.find((c) => focus.includes(c.name)) : undefined);

  if (dominant) {
    // 한 원료가 시장 대부분을 차지하면 단일형과 복합형으로 나눈다 (예: 크레아틴)
    const withIt = direct.filter((p) => ingSets.get(p.id)!.includes(dominant.name));
    const single = withIt.filter((p) => ingSets.get(p.id)!.length === 1);
    const complex = withIt.filter((p) => ingSets.get(p.id)!.length > 1);
    if (single.length >= minSize) groups.push({ signature: dominant.name, variant: "single", members: single });
    if (complex.length >= minSize) groups.push({ signature: dominant.name, variant: "complex", members: complex });
    if (groups.length === 0) groups.push({ signature: dominant.name, variant: "all", members: withIt });
  } else {
    // 각 제품을 가장 특징적인(시장 대비 많이 쓰이는) 원료로 묶는다
    const byLift = [...candidates].sort((a, b) => b.lift - a.lift);
    const assigned = new Map<string, Product[]>();
    for (const p of direct) {
      const s = ingSets.get(p.id)!;
      const sig = byLift.find((c) => s.includes(c.name));
      if (!sig) continue;
      assigned.set(sig.name, [...(assigned.get(sig.name) ?? []), p]);
    }
    for (const [signature, members] of [...assigned.entries()].sort((a, b) => b[1].length - a[1].length)) {
      if (members.length >= minSize) groups.push({ signature, variant: "all", members });
    }
  }
  // 방향이 하나뿐이면 제형으로 한 번 더 나눈다 (예: 크레아틴 단일형 → 분말 / 정)
  if (groups.length === 1 && groups[0].members.length >= 20) {
    const g = groups[0];
    const byShape = new Map<string, Product[]>();
    for (const p of g.members) {
      const k = p.product_shape ?? "미상";
      byShape.set(k, [...(byShape.get(k) ?? []), p]);
    }
    const big = [...byShape.entries()].filter(([k, v]) => k !== "미상" && v.length >= minSize).sort((a, b) => b[1].length - a[1].length);
    if (big.length >= 2) {
      groups.splice(0, 1, ...big.map(([shape, members]) => ({ signature: g.signature, variant: g.variant, shape, members })));
    }
  }
  const kept = groups.slice(0, 4);
  const classified = new Set(kept.flatMap((g) => g.members.map((p) => p.id)));
  const indicators = learnIndicators(direct, ingSets);
  const concepts = kept.map((g, i) => describe(g, `c${i + 1}`, direct, ingSets, lifts, N, lastComplete, scope, standards, indicators, segmentPool));
  return { concepts, unclassified: N - classified.size };
}

function describe(
  g: { signature: string; variant: Concept["variant"]; shape?: string; members: Product[] },
  id: string,
  direct: Product[],
  ingSets: Map<number, string[]>,
  lifts: IngredientLift[],
  N: number,
  lastComplete: string,
  scope: Scope,
  standards: Record<string, Standard>,
  indicators: Map<string, string>,
  segmentPool: Product[]
): Concept {
  const M = g.members;
  const n = M.length;
  const cnt = (f: (p: Product) => string[]) => {
    const m = new Map<string, number>();
    for (const p of M) for (const k of new Set(f(p))) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const companions = cnt((p) => ingSets.get(p.id)!.filter((x) => x !== g.signature))
    .slice(0, 5)
    .map(([name, k]) => ({ name, used: { n: k, of: n } }));
  const forms = cnt((p) => [p.product_shape ?? "미상"]).slice(0, 4).map(([name, k]) => ({ name, used: { n: k, of: n } }));
  const functionTags = cnt(tagsOf).slice(0, 4).map(([name, k]) => ({ name, used: { n: k, of: n } }));
  const singleN = M.filter((p) => ingSets.get(p.id)!.length === 1).length;

  // 신고 추세: 최근 12개월(완결 월까지) vs 그 전 12개월
  const from12 = addMonths(lastComplete, -11);
  const from24 = addMonths(lastComplete, -23);
  const months: string[] = [];
  for (let k = 23; k >= 0; k--) months.push(addMonths(lastComplete, -k));
  const byMonth = new Map(months.map((m) => [m, 0]));
  let last12 = 0;
  let prev12 = 0;
  for (const p of M) {
    const m = monthKey(p.registered_at);
    if (byMonth.has(m)) byMonth.set(m, byMonth.get(m)! + 1);
    if (m >= from12 && m <= lastComplete) last12++;
    else if (m >= from24 && m < from12) prev12++;
  }
  // 최근 12개월 제조사 (공장 이름을 떼고 회사 단위로)
  const makerName = (x: string | null) => {
    const base = (x ?? "").replace(/\(주\)|주식회사|㈜|\s/g, "");
    // 뒤에 붙은 공장 이름만 뗀다 (예: 콜마비앤에이치음성공장 → 콜마비앤에이치, ○○제2공장 → ○○)
    return base.replace(/(제?\d+공장|[가-힣]{2}공장)$/, "") || base || "미상";
  };
  const makerCount = new Map<string, number>();
  for (const p of M) {
    const mk = monthKey(p.registered_at);
    if (mk >= from12 && mk <= lastComplete) makerCount.set(makerName(p.manufacturer), (makerCount.get(makerName(p.manufacturer)) ?? 0) + 1);
  }
  const makersSorted = [...makerCount.entries()].sort((a, b) => b[1] - a[1]);
  const top3 = makersSorted.slice(0, 3).reduce((a, [, n]) => a + n, 0);
  const trend = last12 >= prev12 * 1.2 && last12 - prev12 >= 3 ? "증가" : last12 <= prev12 * 0.8 && prev12 - last12 >= 3 ? "감소" : "유지";

  // 이름 (사실 기반)
  const sig = g.signature;
  const baseLabel =
    g.variant === "single" ? `${sig} 단일형` : g.variant === "complex" ? `${sig} 복합형${companions[0] ? ` (주로 ${companions[0].name} 함께)` : ""}` : `${sig} 중심`;
  const label = g.shape ? `${baseLabel} · ${g.shape}` : baseLabel;

  // 분류 근거
  const sigLift = lifts.find((x) => x.name === sig);
  const basis = [
    g.variant === "all"
      ? `이 콘셉트의 모든 제품에 ${sig}가 들어 있고, 여러 특징 원료를 함께 쓴 제품은 시장 대비 가장 특징적인 원료(${sig})로 분류했어요.`
      : `${sig}가 든 제품 중 ${g.variant === "single" ? "기능성 원료가 이것 하나뿐인 제품(단일형)" : "다른 기능성 원료를 함께 쓴 제품(복합형)"}이에요.`,
    g.shape ? `같은 구성 안에서 제형(${g.shape})으로 나눈 방향이에요.` : "",
    sigLift
      ? `${sig}: 직접 경쟁군 ${pctText(sigLift.inGroup)} · 시장 전체 ${pctText(sigLift.market)} → 시장 대비 ${sigLift.lift.toFixed(1)}배`
      : "",
  ].filter(Boolean);

  // 제품 카드
  const cards = M.map(card).sort((a, b) => (b.registeredAt ?? "").localeCompare(a.registeredAt ?? ""));
  const coreSet = [sig, ...companions.slice(0, 3).map((c) => c.name)];
  const jacc = (c: ProductCard) => {
    const s = new Set(c.ingredients);
    const inter = coreSet.filter((x) => s.has(x)).length;
    return inter / (new Set([...coreSet, ...c.ingredients]).size || 1);
  };
  const recentBonus = (c: ProductCard) => (c.registeredAt && c.registeredAt.slice(0, 7) >= addMonths(lastComplete, -23) ? 0.3 : 0);
  const representative = [...cards].sort((a, b) => jacc(b) + recentBonus(b) - (jacc(a) + recentBonus(a)))[0];

  // 아이디어와 가장 가까운 품목 = 직접 경쟁 품목
  const ideaTerms = [...scope.definingTerms, ...scope.conditions, ...(scope.target.label ? [scope.target.label] : [])]
    .flatMap((t) => t.split(/\s+/))
    .filter((t, i, arr) => t.length >= 2 && arr.indexOf(t) === i);
  const closeness = (c: ProductCard) =>
    jacc(c) +
    recentBonus(c) +
    0.25 * ideaTerms.filter((t) => c.name.includes(t)).length +
    0.2 * scope.conditions.filter((cond) => c.shape && cond.includes(c.shape)).length +
    0.1 * scope.need.functionTags.filter((t) => c.functionTags.includes(t)).length;
  const comp = [...cards].sort((a, b) => closeness(b) - closeness(a))[0];

  // 사양 검토 표
  const spec: SpecRow[] = cnt((p) => ingSets.get(p.id)!)
    .slice(0, 10)
    .map(([name, k]) => {
      const amounts = new Map<string, number>();
      for (const p of M) {
        if (!ingSets.get(p.id)!.includes(name)) continue;
        const ind = indicators.get(name);
        const d = (p.ingredient_dosages ?? []).find(
          (x) => x.ingredient && (canonicalIngredient(x.ingredient) === name || (ind && x.ingredient.trim() === ind))
        );
        if (d?.amount) amounts.set(d.amount.replace(/\s+/g, ""), (amounts.get(d.amount.replace(/\s+/g, "")) ?? 0) + 1);
      }
      const common = [...amounts.entries()].sort((a, b) => b[1] - a[1])[0];
      const std = findStandard(standards, name);
      const ind = indicators.get(name);
      return {
        name,
        used: { n: k, of: n },
        dosage: common ? (ind ? `${ind} ${common[0]}` : common[0]) : null,
        dosageN: [...amounts.values()].reduce((a, b) => a + b, 0),
        standard: std ? formatStandard(std) : null,
        // 지표성분으로 적힌 표시량은 원료 기준과 단위가 달라 비교하지 않는다
        position: std && common && !ind ? position(common[0], std) : null,
      };
    });

  // 개별인정 원료
  const recCount = new Map<string, number>();
  for (const p of M) for (const no of new Set(p.recognition_nos ?? [])) recCount.set(no, (recCount.get(no) ?? 0) + 1);
  const recognitions = [...recCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([no, used]) => ({ no, used, company: null, material: null }));

  // 차별화 후보 (사실)
  const differentiation: string[] = [];
  // 제형 빈자리: 같은 고객을 겨냥한 직접 경쟁군에서는 흔한데 이 콘셉트에는 드문 제형
  const directShape = new Map<string, number>();
  for (const p of direct) directShape.set(p.product_shape ?? "미상", (directShape.get(p.product_shape ?? "미상") ?? 0) + 1);
  for (const [shape, dn] of directShape) {
    if (g.shape || shape === "미상" || !(shape in SHAPE_MARKET)) continue;
    const k = forms.find((x) => x.name === shape)?.used.n ?? M.filter((p) => p.product_shape === shape).length;
    if (dn / N >= 0.1 && k / n < 0.05 && N > n)
      differentiation.push(`${shape} 제형은 직접 경쟁군 ${pctText({ n: dn, of: N })}에서 쓰이지만 이 콘셉트에서는 ${n}개 중 ${k}개뿐이에요.`);
  }
  const marketChar = lifts.filter((x) => x.lift >= 2 && x.inGroup.n >= Math.max(3, N * 0.05) && x.name !== sig);
  for (const x of marketChar.slice(0, 4)) {
    const inC = M.filter((p) => ingSets.get(p.id)!.includes(x.name)).length;
    if (inC / n < 0.1) differentiation.push(`직접 경쟁군에서 특징적인 ${x.name}(${pctText(x.inGroup)})을 이 콘셉트는 ${n}개 중 ${inC}개만 써요.`);
  }
  if (g.variant === "single") {
    // 복합형 시장성이 관측되지 않았다면 보조 성분 추가를 권하지 않는다
    // 단일형만 보기로 걸러 낸 복합형도 포함해 센다
    const pool = [...direct, ...segmentPool];
    const isComplexWithSig = (p: Product) => {
      const s = ingredientsOf(p);
      return s.includes(sig) && s.length > 1;
    };
    const complexRecent = pool.filter((p) => isComplexWithSig(p) && monthKey(p.registered_at) >= from12).length;
    const complexPrev = pool.filter(
      (p) => isComplexWithSig(p) && monthKey(p.registered_at) >= from24 && monthKey(p.registered_at) < from12
    ).length;
    differentiation.push(
      complexRecent > complexPrev * 1.2 && complexRecent - complexPrev >= 3
        ? `같은 원료의 복합형 신고도 늘었어요(최근 12개월 ${complexRecent}건, 그 전 ${complexPrev}건). 보조 성분 조합을 검토할 근거가 있어요.`
        : `복합형 신고는 늘지 않았어요(최근 12개월 ${complexRecent}건, 그 전 ${complexPrev}건). 보조 성분을 더하는 방향은 근거가 약해요.`
    );
  }
  const sigSpec = spec.find((s) => s.name === sig);
  if (sigSpec?.position === "하한 근처") differentiation.push(`${sig} 표시량은 대부분 식약처 기준의 하한 근처예요(${sigSpec.standard}). 함량을 차별점으로 삼을 여지가 있어요.`);
  for (const r of recognitions) if (r.used <= 3) differentiation.push(`개별인정 원료 제${r.no}호는 이 콘셉트에서 ${r.used}개 제품만 써요.`);

  // 근거 수준
  const evidenceWhy = [`분류된 제품 ${n}개`, `최근 12개월 신고 ${last12}건`, "판매·구매 반응 자료 미연결"];
  const evidence: Concept["evidence"] = n >= 30 && last12 >= 10 ? "높음" : n >= 10 ? "중간" : "낮음";

  // 직접 경쟁 품목 설명 (사실)
  const sameCustomerWhy = [
    ...scope.need.functionTags.filter((t) => comp.functionTags.includes(t)).map((t) => `같은 기능성(${t})을 표시해요.`),
    comp.ingredients.includes(sig) ? `핵심 원료 ${sig}를 써요.` : "",
    ideaTerms.filter((t) => comp.name.includes(t)).length ? `제품명에 '${ideaTerms.filter((t) => comp.name.includes(t)).join("', '")}'가 들어가 같은 고객을 겨냥해요.` : "",
    comp.registeredAt ? `${comp.registeredAt.slice(0, 7).replace("-", ".")} 신고로 이 콘셉트 안에서 최근 제품이에요.` : "",
  ].filter(Boolean);
  const medianIng = [...cards.map((c) => c.ingredients.length)].sort((a, b) => a - b)[Math.floor(n / 2)] ?? 0;
  const strengths = [
    comp.ingredients.length > medianIng ? `기능성 원료 ${comp.ingredients.length}종으로 이 콘셉트 중간값(${medianIng}종)보다 많아요.` : "",
    comp.recognitionNos.length ? `개별인정 원료(제${comp.recognitionNos.join("·")}호)를 써요.` : "",
    comp.functionTags.length >= 2 ? `기능성 ${comp.functionTags.length}가지(${comp.functionTags.slice(0, 3).join(", ")})를 함께 표시해요.` : "",
  ].filter(Boolean);

  return {
    id,
    signature: sig,
    variant: g.variant,
    shape: g.shape ?? null,
    label,
    size: { n, of: N },
    basis,
    companions,
    forms,
    functionTags,
    singleShare: { n: singleN, of: n },
    supply: { last12, prev12, trend, series: months.map((m) => ({ m, v: byMonth.get(m)! })) },
    scale: {
      shareOfAllLast12: null,
      makersLast12: makersSorted.length,
      topMakerShare: last12 ? top3 / last12 : null,
      topMakers: makersSorted.slice(0, 3).map(([name, n]) => ({ name, n })),
    },
    demand: null,
    representative,
    competitor: { product: comp, retail: [], sameCustomerWhy, strengths },
    spec,
    recognitions,
    differentiation: differentiation.slice(0, 5),
    evidence,
    evidenceWhy,
    products: cards.slice(0, 40),
  };
}

/**
 * 원료 → 표시량 항목(지표성분) 짝 찾기.
 * 기준규격 표시량은 원료 이름이 아니라 지표성분(회화나무열매추출물 → 소포리코사이드)으로 적힌 경우가 많다.
 * 한 제품에서 이름이 짝지어지지 않은 원료와 표시량 항목이 각각 하나씩 남으면 그 둘을 짝으로 보고, 제품들에서 표를 모은다.
 */
export function learnIndicators(products: Product[], ingSets: Map<number, string[]>): Map<string, string> {
  const votes = new Map<string, Map<string, number>>();
  for (const p of products) {
    const ings = ingSets.get(p.id) ?? [];
    const ds = (p.ingredient_dosages ?? []).filter((d) => d.ingredient);
    const matched = new Set(ds.map((d) => canonicalIngredient(d.ingredient!)));
    const leftI = ings.filter((i) => !matched.has(i));
    const leftD = ds.filter((d) => !ings.includes(canonicalIngredient(d.ingredient!)));
    if (leftI.length !== 1 || leftD.length !== 1) continue;
    const v = votes.get(leftI[0]) ?? new Map<string, number>();
    const key = leftD[0].ingredient!.trim();
    v.set(key, (v.get(key) ?? 0) + 1);
    votes.set(leftI[0], v);
  }
  const out = new Map<string, string>();
  for (const [ing, v] of votes) {
    const [best, n] = [...v.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n >= 2) out.set(ing, best);
  }
  return out;
}

/** 표시량이 고시 기준 범위의 어디쯤인지 (단위가 같을 때만) */
function position(amount: string, std: Standard): string | null {
  const m = amount.replace(/,/g, "").match(/([\d.]+)\s*(mg|μg|㎍|ug|g)\b/i);
  if (!m || std.low == null || std.high == null || std.high <= std.low) return null;
  let v = Number(m[1]);
  const unit = m[2].toLowerCase().replace("㎍", "μg").replace("ug", "μg");
  const su = std.unit.toLowerCase().replace("㎍", "μg").replace("ug", "μg");
  const toMg: Record<string, number> = { g: 1000, mg: 1, "μg": 0.001 };
  if (!(unit in toMg) || !(su in toMg)) return null;
  v = (v * toMg[unit]) / toMg[su];
  const r = (v - std.low) / (std.high - std.low);
  if (r < -0.05) return "기준 하한 미만";
  if (r > 1.05) return "기준 상한 초과";
  return r < 0.33 ? "하한 근처" : r < 0.67 ? "중간" : "상한 근처";
}

/* ───────── 4. 콘셉트 전용 검색 수요 ───────── */

const ANCHOR = "비타민";

/** 비타민 대비 검색 규모 표기: 아주 작으면 '0.1% 미만' */
export function scaleText(v: number | null): string {
  if (v == null) return "알 수 없음";
  if (v < 0.1) return "0.1% 미만";
  return `${v < 10 ? v.toFixed(1) : Math.round(v)}%`;
}

export async function attachDemand(a: Analysis): Promise<void> {
  const term = a.scope.need.functionTags[0]?.split(" ")[0] ?? a.scope.definingTerms[0] ?? null;
  const SHAPE_WORD: Record<string, string> = { 분말: "분말", 정: "알약", 캡슐: "캡슐", 젤리: "젤리", 액상: "음료", 환: "환" };
  const groups = a.concepts.map((c) => {
    const s = shortName(c.signature);
    if (c.shape && SHAPE_WORD[c.shape]) return { name: c.id, keywords: [`${s} ${SHAPE_WORD[c.shape]}`], kind: "concept" as const };
    if (term && !s.includes(term) && !term.includes(s)) return { name: c.id, keywords: [`${term} ${s}`, `${s} ${term}`], kind: "concept" as const };
    if (c.variant === "complex" && c.companions[0]) return { name: c.id, keywords: [`${s} ${shortName(c.companions[0].name)}`], kind: "concept" as const };
    return { name: c.id, keywords: [s], kind: "ingredient-general" as const };
  });
  if (groups.length === 0) return;
  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/naver-trend-query`;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      // '비타민'을 같은 요청에 넣어, 상대값인 검색량을 비타민 대비 규모로 읽는다
      body: JSON.stringify({ groups: [...groups.map(({ name, keywords }) => ({ name, keywords })), { name: "anchor", keywords: [ANCHOR] }] }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    const body = await r.json();
    if (!body?.ok) throw new Error(body?.error ?? `HTTP ${r.status}`);
    const anchorVals: number[] = (body.groups.find((x: any) => x.name === "anchor")?.data ?? []).map((p: any) => p.v);
    const anchorRecent = avg(anchorVals.slice(-3));
    for (const c of a.concepts) {
      const g = groups.find((x) => x.name === c.id)!;
      const series: { m: string; v: number }[] = body.groups.find((x: any) => x.name === c.id)?.data ?? [];
      const vals = series.map((p) => p.v);
      const recent = avg(vals.slice(-3));
      const base = avg(vals.slice(-15, -3));
      const enough = vals.filter((v) => v > 0).length >= 6 && base > 0;
      const pct = enough ? Math.round((recent / base - 1) * 100) : null;
      c.demand = {
        kind: g.kind,
        keywords: g.keywords,
        recent,
        base,
        pct,
        trend: pct == null ? "관측 부족" : pct >= 10 ? "증가" : pct <= -10 ? "감소" : "유지",
        series: series.slice(-24),
        scaleVsAnchor: anchorRecent > 0 ? Math.round((recent / anchorRecent) * 10000) / 100 : null,
        anchor: ANCHOR,
      };
    }
  } catch (e) {
    console.error("[demand] 조회 실패", e);
  }
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/* ───────── 5. 어디에 먼저 투자할지 ───────── */

export function decide(a: Analysis): Decision[] {
  const scored = a.concepts.map((c) => {
    const d = c.demand?.kind === "concept" ? c.demand.trend : "관측 부족";
    let score = 0;
    const facts: string[] = [];
    if (d === "증가") score += 2;
    else if (d === "유지") score += 1;
    else if (d === "감소") score -= 1;
    if (c.supply.trend === "증가") score += 1;
    if (c.supply.trend === "감소") score -= 1;
    if (c.evidence === "높음") score += 1;
    if (c.evidence === "낮음") score -= 1;
    const crowded = c.supply.last12 >= 40;
    if (crowded) score -= 1;
    // 시장 규모: 검색 규모(비타민 대비)와 최근 신고 수
    const scale = c.demand?.kind === "concept" ? c.demand.scaleVsAnchor : null;
    if (scale != null && scale >= 10) score += 2;
    else if (scale != null && scale >= 3) score += 1;
    if (c.supply.last12 >= 10) score += 1;
    // 최근 신고가 거의 없고 검색 규모도 작으면 시장이 형성됐다고 보기 어렵다
    const thin = c.supply.last12 < 3 && (scale == null || scale < 1);
    if (thin) score -= 3;
    facts.push(
      `신고: 최근 12개월 ${c.supply.last12}건, 그 전 12개월 ${c.supply.prev12}건 (${c.supply.trend})`,
      c.demand?.kind === "concept"
        ? `콘셉트 검색어(${c.demand.keywords.join(", ")}): ${c.demand.pct == null ? "검색량이 적어 추세를 판단하기 어려움" : `최근 3개월이 그 전 12개월보다 ${c.demand.pct > 0 ? "+" : ""}${c.demand.pct}%`}`
        : `콘셉트 전용 검색어로 관측된 수요 없음${c.demand ? ` (원료 일반 검색 ${c.demand.pct ?? "–"}%는 고객 수요로 쓰지 않음)` : ""}`,
      `분류 제품 ${c.size.n}개 · 근거 수준 ${c.evidence}`,
      c.demand?.kind === "concept" && c.demand.scaleVsAnchor != null
        ? `검색 규모: '${c.demand.keywords[0]}'는 '${c.demand.anchor}' 검색량의 ${scaleText(c.demand.scaleVsAnchor)}`
        : "검색 규모: 콘셉트 검색어 관측 부족",
      ...(crowded ? [`최근 12개월 신고가 ${c.supply.last12}건으로 경쟁이 붐벼요.`] : []),
      "구매 성과: 판매·리뷰 자료가 연결되지 않아 미확인"
    );
    let next: Decision["next"] = "경쟁 조사 우선";
    if (thin) {
      facts.push("최근 신고와 검색 규모가 모두 작아 시장이 형성됐는지부터 확인해야 해요.");
    } else if (c.evidence !== "낮음") {
      if (d === "증가") next = crowded ? "고객 반응 검증" : "시제품 개발 검토";
      else if (d === "유지" || (d === "관측 부족" && c.supply.trend === "증가")) next = "고객 반응 검증";
    }
    return {
      conceptId: c.id,
      score,
      next,
      axes: { supply: c.supply.trend, demand: d, purchase: "미확인" as const },
      facts,
    };
  });
  const strength = { "시제품 개발 검토": 2, "고객 반응 검증": 1, "경쟁 조사 우선": 0 } as const;
  return scored
    .sort((x, y) => strength[y.next] - strength[x.next] || y.score - x.score)
    .map((s, i) => ({ conceptId: s.conceptId, rank: i + 1, next: s.next, axes: s.axes, facts: s.facts }));
}

/* ───────── 6. 시판 상품·개별인정 상세 붙이기 ───────── */

export async function attachRetailAndRecognitions(a: Analysis): Promise<void> {
  const nos = [...new Set(a.concepts.map((c) => c.competitor.product.reportNumber))];
  const recNos = [...new Set(a.concepts.flatMap((c) => c.recognitions.map((r) => r.no)))];
  const [retail, recs] = await Promise.all([
    nos.length ? supabase.from("retail_listings").select("*").in("report_number", nos) : Promise.resolve({ data: [] as any[] }),
    recNos.length ? supabase.from("ref_recognitions").select("recognition_no,company,material").in("recognition_no", recNos) : Promise.resolve({ data: [] as any[] }),
  ]);
  for (const c of a.concepts) {
    c.competitor.retail = ((retail as any).data ?? []).filter((r: any) => r.report_number === c.competitor.product.reportNumber);
    for (const r of c.recognitions) {
      const hit = ((recs as any).data ?? []).find((x: any) => x.recognition_no === r.no);
      r.company = hit?.company ?? null;
      r.material = hit?.material ?? null;
    }
  }
}
