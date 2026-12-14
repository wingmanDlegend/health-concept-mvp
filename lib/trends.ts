import { unstable_cache } from "next/cache";
import { supabase } from "./supabase";
import { parseDosages } from "../supabase/functions/mfds-collector/parse";

/**
 * 메인 화면용 시장 동향 집계.
 *
 * DB 를 바꾸지 않고(읽기만) health_foods 를 직접 읽어 서버에서 집계한다.
 * 페이지는 요청마다 데이터 버전만 확인하고, 집계 결과는 버전별로 캐시한다.
 *
 * 기준:
 * - "완결된 달"만 쓴다. 수집 시점 직후의 달은 신고분이 일부만 들어와 있어
 *   그대로 쓰면 '최근 급감' 같은 착시가 생긴다.
 * - 최근 3개월(완결 기준) vs 그 직전 12개월을 비교한다.
 * - 원료는 기준규격(quality_standards)의 기능·지표성분명을 쓴다. 저장된 ingredient_dosages 는
 *   수집 시기마다 파서가 달라(예전 72%, 지금 92% 추출) 그대로 비교하면 착시가 생기므로,
 *   집계할 때 모든 행을 같은 파서(parseDosages)로 다시 읽는다.
 *   원재료명(functional_ingredients)은 같은 원료가 수십 가지로 표기돼 집계에 부적합하다.
 * - 전량수출용 제품은 국내 시장 동향에서 제외한다.
 */

type Row = {
  id: number;
  product_name: string | null;
  manufacturer: string | null;
  registered_at: string | null;
  functionality: string | null;
  functional_ingredients: string[] | null;
  quality_standards: string | null;
  nutrients?: Set<string>; // 집계 중 채움
};

export type MonthCount = { month: string; count: number; complete: boolean };
export type ShareChange = {
  name: string;
  recentCount: number;
  recentShare: number; // 0~1
  baseShare: number; // 0~1
  isNew: boolean;
};
export type RecentProduct = {
  id: number;
  name: string;
  manufacturer: string;
  date: string;
  tags: string[];
};
export type MakerCount = { name: string; count: number };

export type Trends = {
  dataThrough: string; // DB 상 가장 최근 신고일
  collectedAt: string | null; // 마지막 수집 시각
  recentLabel: string; // 예: "2026년 1~3월"
  recentTotal: number;
  baseMonthlyAvg: number;
  recentMonthlyAvg: number;
  months: MonthCount[];
  risingNutrients: ShareChange[];
  topNutrients: ShareChange[];
  functions: ShareChange[];
  makers: MakerCount[];
  latest: RecentProduct[];
};

const PAGE = 1000;
const SELECT =
  "id,product_name,manufacturer,registered_at,functionality,functional_ingredients,quality_standards";

export type DataVersion = {
  total: number; // health_foods 전체 행 수
  collectedAt: string | null; // 마지막 수집 시각
  dataThrough: string; // 가장 최근 신고일
};

/**
 * DB 의 "현재 버전"을 가볍게 읽는다 (쿼리 3개, 수십 ms, 모두 인덱스로 처리).
 * 메인 페이지는 요청마다 이것만 확인하고, 버전이 바뀌었을 때만 무거운 집계를 다시 한다.
 * DB 가 잠깐 느려 시간 초과가 나는 경우가 있어 한 번 더 시도한다.
 */
export async function getDataVersion(): Promise<DataVersion | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await readDataVersion();
    } catch (err) {
      console.error(`[trends] version check failed (attempt ${attempt}):`, describe(err));
      if (attempt < 2) await new Promise((r) => setTimeout(r, 400));
    }
  }
  return null;
}

async function readDataVersion(): Promise<DataVersion> {
  const [cnt, col, top] = await Promise.all([
    supabase.from("health_foods").select("id", { count: "exact", head: true }),
    supabase
      .from("health_foods")
      .select("collected_at")
      .order("collected_at", { ascending: false, nullsFirst: false })
      .limit(1),
    supabase
      .from("health_foods")
      .select("registered_at")
      .not("registered_at", "is", null)
      .order("registered_at", { ascending: false })
      .limit(1),
  ]);
  if (cnt.error) throw cnt.error;
  if (col.error) throw col.error;
  if (top.error || !top.data?.[0]?.registered_at) throw top.error ?? new Error("no data");
  return {
    total: cnt.count ?? 0,
    collectedAt: col.data?.[0]?.collected_at ?? null,
    dataThrough: top.data[0].registered_at,
  };
}

/** HEAD 요청 오류는 message 가 비어 있어 로그만 봐서는 원인을 알 수 없다. 코드·상태를 같이 남긴다. */
function describe(err: unknown) {
  const e = err as any;
  return { message: e?.message, code: e?.code, details: e?.details, hint: e?.hint, status: e?.status };
}

/**
 * 동향 집계. 결과는 데이터 버전(행 수 + 마지막 수집 시각 + 최근 신고일)을 키로 캐시한다.
 * 수집기가 새 제품을 넣으면 버전이 바뀌므로, 다음 방문 때 바로 새로 집계된다.
 */
export async function getTrends(v: DataVersion): Promise<Trends | null> {
  try {
    const cached = unstable_cache(
      () => computeTrends(v),
      ["trends-v5", String(v.total), v.collectedAt ?? "-", v.dataThrough],
      { revalidate: 86400 }
    );
    return await cached();
  } catch (err) {
    // 실패는 캐시되지 않는다 (computeTrends 가 throw 하므로)
    console.error("[trends] failed:", describe(err));
    return null;
  }
}

/**
 * 마지막으로 성공한 동향. DB 가 잠깐 응답하지 않아도 메인 화면이 비지 않도록 쓰는 예비본이다.
 * 고정 키라서 기한이 지나도 새 집계가 성공하기 전까지는 이전 값을 그대로 돌려준다.
 */
const lastGoodTrends = unstable_cache(
  async () => {
    const v = await readDataVersion();
    return { version: v, trends: await computeTrends(v) };
  },
  ["trends-last-good-v1"],
  { revalidate: 3600 }
);

let lastGoodInMemory: { version: DataVersion; trends: Trends } | null = null;

export type TrendsResult = {
  version: DataVersion | null;
  trends: Trends | null;
  /** true 면 최신 확인에 실패해 이전에 집계한 자료를 보여 주는 중 */
  stale: boolean;
};

/** 메인 페이지용: 최신 동향을 돌려주고, 실패하면 마지막으로 성공한 동향으로 대신한다. */
export async function getTrendsForPage(): Promise<TrendsResult> {
  const version = await getDataVersion();
  if (version) {
    const trends = await getTrends(version);
    if (trends) {
      lastGoodInMemory = { version, trends };
      // 예비본이 없으면 만들어 두고, 있으면 기한에 맞춰 뒤에서 갱신된다.
      lastGoodTrends().catch(() => {});
      return { version, trends, stale: false };
    }
  }
  if (lastGoodInMemory) return { ...lastGoodInMemory, stale: true };
  try {
    const fb = await lastGoodTrends();
    return { ...fb, stale: true };
  } catch (err) {
    console.error("[trends] fallback failed:", describe(err));
    return { version: null, trends: null, stale: false };
  }
}

async function computeTrends(v: DataVersion): Promise<Trends> {
  // 최근 20개월치만 읽는다 (최근 3 + 비교 12 + 미완결 여유분)
  const from = addMonths(monthStart(v.dataThrough), -20);
  const { count, error: e2 } = await supabase
    .from("health_foods")
    .select("id", { count: "exact", head: true })
    .gte("registered_at", from);
  if (e2 || count == null) throw e2 ?? new Error("count failed");

  const pages = Math.ceil(count / PAGE);
  const chunks = await Promise.all(
    Array.from({ length: pages }, (_, i) =>
      supabase
        .from("health_foods")
        .select(SELECT)
        .gte("registered_at", from)
        .order("id", { ascending: true })
        .range(i * PAGE, i * PAGE + PAGE - 1)
    )
  );
  const rows: Row[] = [];
  for (const c of chunks) {
    if (c.error) throw c.error;
    rows.push(...((c.data ?? []) as Row[]));
  }
  const domestic = rows.filter((r) => !isExportOnly(r.product_name));

  return aggregate(domestic, v.dataThrough, v.collectedAt);
}

function aggregate(
  rows: Row[],
  dataThrough: string,
  collectedAt: string | null
): Trends {
  // 1) 월별 건수 + 완결된 달 판정
  const byMonth = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.registered_at) continue;
    const m = r.registered_at.slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m)!.push(r);
  }
  const monthKeys = [...byMonth.keys()].sort();
  const counts = monthKeys.map((m) => byMonth.get(m)!.length);
  const median = [...counts].sort((a, b) => a - b)[Math.floor(counts.length / 2)] ?? 0;
  // 끝에서부터, 중앙값의 60% 미만인 달은 '아직 덜 들어온 달'로 본다
  let lastComplete = monthKeys.length - 1;
  while (lastComplete > 0 && counts[lastComplete] < median * 0.6) lastComplete--;

  const months: MonthCount[] = monthKeys.map((m, i) => ({
    month: m,
    count: counts[i],
    complete: i <= lastComplete,
  }));

  const recentKeys = monthKeys.slice(Math.max(0, lastComplete - 2), lastComplete + 1);
  const baseKeys = monthKeys.slice(
    Math.max(0, lastComplete - 14),
    Math.max(0, lastComplete - 2)
  );
  const recent = recentKeys.flatMap((m) => byMonth.get(m)!);
  const base = baseKeys.flatMap((m) => byMonth.get(m)!);

  // 2) 기능성분(표준명) 점유율 변화
  for (const r of rows) {
    r.nutrients = new Set(
      parseDosages(r.quality_standards)
        .map((d) => normalizeNutrient(d.ingredient))
        .filter(Boolean)
    );
  }
  const nutrientsOf = (r: Row) => r.nutrients ?? new Set<string>();
  const recentWithN = recent.filter((r) => nutrientsOf(r).size > 0);
  const baseWithN = base.filter((r) => nutrientsOf(r).size > 0);
  const nutrientChanges = shareChanges(recentWithN, baseWithN, nutrientsOf);

  const risingNutrients = nutrientChanges
    .filter((c) => c.recentCount >= 12 && c.recentShare > c.baseShare)
    .sort((a, b) => lift(b) - lift(a))
    .slice(0, 8);
  const topNutrients = [...nutrientChanges]
    .filter((c) => !BASIC_NUTRIENTS.has(c.name))
    .sort((a, b) => b.recentShare - a.recentShare)
    .slice(0, 10);

  // 3) 기능성 분류 점유율
  const functionsOf = (r: Row) =>
    new Set(
      (r.functionality ?? "")
        .split(",")
        .map((f) => normalizeFunction(f))
        .filter(Boolean)
    );
  const recentWithF = recent.filter((r) => r.functionality);
  const baseWithF = base.filter((r) => r.functionality);
  const functions = shareChanges(recentWithF, baseWithF, functionsOf)
    .sort((a, b) => b.recentShare - a.recentShare)
    .slice(0, 12);

  // 4) 최근 3개월 활발한 제조사
  const makerCount = new Map<string, number>();
  for (const r of recent) {
    const n = normalizeMaker(r.manufacturer);
    if (n) makerCount.set(n, (makerCount.get(n) ?? 0) + 1);
  }
  const makers = [...makerCount.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  // 5) 가장 최근 신고 제품
  const latest: RecentProduct[] = [...rows]
    .filter((r) => r.registered_at && r.product_name)
    .sort((a, b) =>
      a.registered_at === b.registered_at
        ? b.id - a.id
        : (b.registered_at! > a.registered_at! ? 1 : -1)
    )
    .slice(0, 8)
    .map((r) => {
      const fn = [...functionsOf(r)];
      const nu = [...nutrientsOf(r)];
      return {
        id: r.id,
        name: r.product_name!,
        manufacturer: normalizeMaker(r.manufacturer) || "-",
        date: r.registered_at!,
        tags: (fn.length ? fn : nu).slice(0, 3),
      };
    });

  const baseMonthlyAvg = baseKeys.length ? Math.round(base.length / baseKeys.length) : 0;
  const recentMonthlyAvg = recentKeys.length
    ? Math.round(recent.length / recentKeys.length)
    : 0;

  return {
    dataThrough,
    collectedAt,
    recentLabel: periodLabel(recentKeys),
    recentTotal: recent.length,
    baseMonthlyAvg,
    recentMonthlyAvg,
    months: months.slice(-15),
    risingNutrients,
    topNutrients,
    functions,
    makers,
    latest,
  };
}

function shareChanges(
  recent: Row[],
  base: Row[],
  keysOf: (r: Row) => Set<string>
): ShareChange[] {
  const rc = new Map<string, number>();
  const bc = new Map<string, number>();
  for (const r of recent) for (const k of keysOf(r)) rc.set(k, (rc.get(k) ?? 0) + 1);
  for (const r of base) for (const k of keysOf(r)) bc.set(k, (bc.get(k) ?? 0) + 1);
  const rn = Math.max(recent.length, 1);
  const bn = Math.max(base.length, 1);
  return [...rc.entries()].map(([name, c]) => ({
    name,
    recentCount: c,
    recentShare: c / rn,
    baseShare: (bc.get(name) ?? 0) / bn,
    isNew: !bc.has(name),
  }));
}

const lift = (c: ShareChange) => c.recentShare / Math.max(c.baseShare, 0.002);

/** 어느 종합비타민에나 들어가는 기본 영양소 — '많이 쓰는 원료'에서 빼야 특징이 보인다 */
const BASIC_NUTRIENTS = new Set([
  "아연", "비타민D", "비타민B6", "비타민B1", "나이아신", "비타민B2", "비타민E",
  "비타민C", "판토텐산", "비오틴", "엽산", "마그네슘", "망간", "셀레늄",
  "비타민B12", "비타민A", "비타민K", "칼슘", "크롬", "철", "구리", "몰리브덴",
  "요오드", "베타카로틴",
]);

const NUTRIENT_ALIASES: Record<string, string> = {
  셀렌: "셀레늄",
  "EPA와DHA의합": "오메가3(EPA+DHA)",
  "EPA및DHA의합": "오메가3(EPA+DHA)",
  "진세노사이드Rg1,Rb1및Rg3의합": "홍삼(진세노사이드)",
  "총(-)-Hydroxycitricacid": "가르시니아(HCA)",
  코로솔산: "바나바잎(코로솔산)",
  실리마린: "밀크씨슬(실리마린)",
  플라보놀배당체: "은행잎(플라보놀)",
  로르산: "쏘팔메토(로르산)",
  로사빈: "홍경천(로사빈)",
  카테킨: "녹차(카테킨)",
  "프로바이오틱스수": "프로바이오틱스",
  총지아잔틴: "지아잔틴",
  엠에스엠: "MSM",
  "Gly-Pro-Val-Gly-Pro-Ser": "콜라겐펩타이드",
  크레아틴모노하이드레이트: "크레아틴",
  크레아틴: "크레아틴",
  조단백질: "단백질",
};

export function normalizeNutrient(raw: string): string {
  let s = raw.trim();
  if (!s) return "";
  // 기준규격 파싱 오류로 성상 문구 등이 섞여 들어온 값은 버린다.
  // 예: "고유의향미가있고이미,이취가없는노란색의원형젤리2)비타민D", "의80~150%비타민B6"
  if (s.length > 24 || /%|이취|향미|성상|\d\)|^의/.test(s)) return "";
  s = s.replace(/\((?:[A-Za-z][^)]*)\)$/, ""); // "타우린(Taurine)" → "타우린"
  const compact = s.replace(/\s+/g, "");
  if (NUTRIENT_ALIASES[compact]) return NUTRIENT_ALIASES[compact];
  // 공백만 다른 표기 통일: "비타민 D" → "비타민D"
  return compact;
}

// 2026-12-14 API 전환 후 태그는 기능성 문구에서 직접 만든다(supabase/functions/mfds-api-sync/tags.ts).
// 예전 홈페이지 태그가 남은 제품(목록에서 빠진 2천여 건)도 같은 이름으로 묶는다.
const FUNCTION_ALIASES: Record<string, string> = {
  장: "장 건강",
  유해균억제: "장 건강",
  "인지기능/기억력": "기억력·인지",
  기억력개선: "기억력·인지",
  인지기능: "기억력·인지",
  기억력: "기억력·인지",
  인지능력개선: "기억력·인지",
  피로: "피로 개선",
  피로개선: "피로 개선",
  눈: "눈 건강",
  눈건강: "눈 건강",
  체지방: "체지방 감소",
  체지방감소: "체지방 감소",
  피부: "피부 건강",
  피부건강: "피부 건강",
  "관절/뼈": "뼈·관절",
  "뼈/관절": "뼈·관절",
  관절: "뼈·관절",
  뼈: "뼈·관절",
  간: "간 건강",
  간건강: "간 건강",
  치아: "치아·구강",
  치아건강: "치아·구강",
  혈압조절: "혈압",
  혈당조절: "혈당",
  전립선건강: "전립선",
  긴장: "긴장 완화",
  수면건강: "수면",
  수면의질: "수면",
  "월경전불편한상태": "월경 전 상태",
  "월경전상태개선": "월경 전 상태",
  "호르몬(갱년기건강)": "갱년기 여성",
  갱년기여성: "갱년기 여성",
  갱년기남성: "갱년기 남성",
  혈중중성지방: "혈중 중성지방",
  혈중중성지방개선: "혈중 중성지방",
  운동수행능력: "운동 수행",
  근력개선: "근력",
  근육: "근력",
  어린이키성장: "어린이 키성장",
  "칼슘흡수촉진": "칼슘 흡수",
  칼슘흡수: "칼슘 흡수",
  과민면역: "과민 면역",
};

function normalizeFunction(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const compact = s.replace(/\s+/g, "");
  return FUNCTION_ALIASES[compact] ?? s;
}

function normalizeMaker(raw: string | null): string {
  if (!raw) return "";
  // "콜마비앤에이치(주)세종3공장", "주식회사 성진바이오제1공장", "(주)한미양행 선유공장"
  // → 공장 표기를 떼고 회사 단위로 묶는다.
  let s = raw
    .replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  s = s.replace(/제?\s?\d+\s?공장$/, "").trim(); // 붙어 있는 "제1공장", "세종3공장"의 숫자 부분
  const parts = s.split(" ");
  if (parts.length > 1 && /공장$|[가-힣]+\d*$/.test(parts[parts.length - 1]) && /공장$/.test(raw)) {
    parts.pop(); // 띄어 쓴 지명+공장: "선유공장", "세종"
  }
  return parts.join(" ").trim() || raw.trim();
}

function isExportOnly(name: string | null): boolean {
  return !!name && /수출/.test(name);
}

function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

function addMonths(ymd: string, n: number): string {
  const [y, m] = ymd.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

function periodLabel(keys: string[]): string {
  if (keys.length === 0) return "";
  const [y1, m1] = keys[0].split("-").map(Number);
  const [y2, m2] = keys[keys.length - 1].split("-").map(Number);
  return y1 === y2 ? `${y1}년 ${m1}~${m2}월` : `${y1}년 ${m1}월~${y2}년 ${m2}월`;
}
