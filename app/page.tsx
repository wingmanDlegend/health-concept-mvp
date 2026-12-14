import Analyzer from "@/components/Analyzer";
import TrendBoard from "@/components/TrendBoard";
import { getTrendsForPage } from "@/lib/trends";
import { getSignals, getTopRecognitions } from "@/lib/market";
import { getChanges } from "@/lib/changes";

// 페이지는 열릴 때마다 새로 그린다. 무거운 동향 집계는 데이터가 바뀌었을 때만 다시 한다 (lib/trends.ts).
export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("ko-KR");

const krTime = (iso: string) => {
  const d = new Date(iso);
  const now = new Date();
  const fmtDay = (x: Date) => x.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
  const hm = d.toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false });
  return fmtDay(d) === fmtDay(now) ? `오늘 ${hm}` : `${fmtDay(d).replace(/\.$/, "")} ${hm}`;
};

export default async function Page({
  searchParams,
}: {
  searchParams?: { q?: string; focus?: string; seg?: string; from?: string };
}) {
  const [{ version, trends, stale }, signals, recognitions, changes] = await Promise.all([
    getTrendsForPage(),
    getSignals().catch((e) => (console.error("[page] signals", e), [])),
    getTopRecognitions().catch((e) => (console.error("[page] recognitions", e), [])),
    getChanges().catch((e) => (console.error("[page] changes", e), [])),
  ]);
  const carried = {
    focus: typeof searchParams?.focus === "string" ? searchParams.focus.slice(0, 30) : undefined,
    seg: searchParams?.seg === "single" || searchParams?.seg === "complex" ? searchParams.seg : undefined,
    from: typeof searchParams?.from === "string" && /^\d{4}-\d{2}-01$/.test(searchParams.from) ? searchParams.from : undefined,
  };
  const q = typeof searchParams?.q === "string" ? searchParams.q.slice(0, 200) : "";

  return (
    <div className="min-h-screen">
      <a href="#analyze" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        본문으로 건너뛰기
      </a>
      <header className="sticky top-0 z-40 border-b border-rule bg-paper/90 backdrop-blur supports-[backdrop-filter]:bg-paper/75">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-5 sm:px-8">
          <a href="/" className="flex min-w-0 items-baseline gap-2" aria-label="건기식분 홈">
            <span className="text-[17px] font-extrabold tracking-[-0.02em]">건기식분</span>
            <span className="hidden truncate text-xs font-medium text-muted sm:inline">건강기능식품 분석 플랫폼</span>
          </a>
          <nav aria-label="주요 메뉴" className="flex items-center gap-1 text-sm font-semibold">
            <a href="#analyze" className="rounded-md px-2.5 py-1.5 hover:bg-white">기획 방향 분석</a>
            <a href="#trends" className="rounded-md px-2.5 py-1.5 hover:bg-white">시장 동향</a>
            {version && (
              <span
                className="num ml-2 hidden items-center gap-1.5 rounded-full border border-rule bg-white px-2.5 py-1 text-xs font-medium text-muted md:inline-flex"
                title="식약처 건강기능식품 품목제조신고 데이터"
              >
                <i className="h-1.5 w-1.5 rounded-full bg-pill" aria-hidden="true" />
                제품 {fmt(version.total)}건
                {version.collectedAt ? ` · ${krTime(version.collectedAt)} 갱신` : ""}
              </span>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-24 sm:px-8">
        <Analyzer
          initialQuery={q}
          initialCarried={carried.focus || carried.seg || carried.from ? carried : null}
          trending={trends?.risingNutrients.slice(0, 4).map((c) => c.name) ?? []}
        />
        <TrendBoard trends={trends} stale={stale} signals={signals} recognitions={recognitions} changes={changes} />
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-5 py-8 text-xs leading-relaxed text-muted sm:px-8">
          <p className="text-sm font-extrabold text-ink">건기식분 <span className="font-medium text-muted">건강기능식품 분석 플랫폼</span></p>
          <p>
            자료: 식품의약품안전처 건강기능식품 품목제조신고 공개자료. 제품 기획 리서치용 도구이며,
            의학적·규제적 판단을 대신하지 않아요. AI 작성 표시가 있는 내용은 반드시 검토 후 사용하세요.
          </p>
          <p>© 오래핏 주식회사</p>
        </div>
      </footer>
    </div>
  );
}
