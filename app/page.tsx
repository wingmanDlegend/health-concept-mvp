import Link from "next/link";
import { redirect } from "next/navigation";
import SiteHeader, { SiteFooter } from "@/components/SiteHeader";
import { getTrendsForPage } from "@/lib/trends";
import { getChanges } from "@/lib/changes";

export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("ko-KR");
const f1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("ko-KR");

const EXAMPLES = ["여성 갱년기 호르몬 밸런스 제품", "눈 건강을 챙기고 싶은 40대 직장인용 영양제", "수험생 집중력·피로 개선"];

/**
 * 처음 화면: 두 메뉴(기획 방향 분석 · 시장 동향)로 들어가는 입구.
 * 예전 공유 링크(/?q=...)는 기획 방향 분석으로 넘긴다.
 */
export default async function Home({ searchParams }: { searchParams?: Record<string, string | undefined> }) {
  if (searchParams?.q) {
    const qs = new URLSearchParams();
    for (const k of ["q", "focus", "seg", "from"]) if (searchParams[k]) qs.set(k, String(searchParams[k]));
    redirect(`/analyze?${qs.toString()}`);
  }

  const [{ version, trends }, changes] = await Promise.all([
    getTrendsForPage().catch(() => ({ version: null, trends: null, stale: false })),
    getChanges().catch(() => []),
  ]);
  const change = trends && trends.baseMonthlyAvg > 0 ? Math.round((trends.recentMonthlyAvg / trends.baseMonthlyAvg - 1) * 100) : null;

  return (
    <div className="min-h-screen">
      <SiteHeader active="home" />
      <main id="main" className="mx-auto max-w-5xl px-5 pb-24 sm:px-8">
        <section className="pt-12 sm:pt-20">
          <h1 className="max-w-3xl text-[2rem] font-extrabold leading-[1.18] tracking-[-0.03em] sm:text-[3.25rem]">
            건강기능식품 기획을
            <br />
            신고 자료로 시작하세요
          </h1>
          <p className="num mt-4 max-w-prose text-[16px] leading-relaxed text-muted sm:text-[17px]">
            식약처에 신고된 건강기능식품 {version ? `${fmt(version.total)}건` : ""}과 네이버 검색 추이로, 만들 제품의 방향을 정하고 시장이
            어디로 움직이는지 살펴봐요.
          </p>
        </section>

        <div className="mt-10 grid gap-6">
          {/* 기획 방향 분석 */}
          <section aria-labelledby="home-analyze" className="flex flex-col rounded-2xl border-[3px] border-ink bg-white p-5 sm:p-7">
            <h2 id="home-analyze" className="text-[1.5rem] font-extrabold tracking-[-0.02em]">
              기획 방향 분석
            </h2>
            <p className="mt-1.5 text-[15px] leading-relaxed text-muted">
              만들고 싶은 제품을 한 줄로 적으면, 직접 경쟁 제품을 골라 검토할 방향과 비교할 품목, 제품 사양, 먼저 할 일을 정리해요.
            </p>
            <form action="/analyze" method="get" className="mt-5 max-w-2xl">
              <label htmlFor="home-q" className="sr-only">
                제품 아이디어
              </label>
              <div className="flex gap-2">
                <input
                  id="home-q"
                  name="q"
                  required
                  maxLength={200}
                  placeholder="예: 여성 갱년기 호르몬 밸런스 제품"
                  className="min-h-[48px] min-w-0 flex-1 rounded-lg border border-[#b9c4be] bg-paper/40 px-3.5 text-[16px] outline-none placeholder:text-[#8f9b95] focus:border-pill focus:bg-white"
                />
                <button
                  type="submit"
                  className="min-h-[48px] shrink-0 rounded-lg bg-pill px-5 text-[15px] font-bold text-white transition-colors hover:bg-[#174a3c]"
                >
                  분석하기
                </button>
              </div>
            </form>
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="예시 아이디어">
              {EXAMPLES.map((ex) => (
                <li key={ex}>
                  <Link
                    href={`/analyze?q=${encodeURIComponent(ex)}`}
                    className="inline-flex min-h-[36px] items-center rounded-full border border-rule px-3 text-[13.5px] font-semibold hover:border-ink"
                  >
                    {ex}
                  </Link>
                </li>
              ))}
            </ul>
            <dl className="mt-6 grid grid-cols-1 gap-3 border-t border-rule pt-5 text-[13px] sm:grid-cols-3 sm:gap-6">
              {[
                ["분석 범위", "대상·기능성·조건을 나눠 직접 경쟁군 확정"],
                ["검토할 방향", "실제 제품을 핵심 원료로 묶은 2~4개"],
                ["다음 결정", "경쟁 조사 · 고객 반응 검증 · 시제품 검토"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="font-bold">{k}</dt>
                  <dd className="mt-0.5 leading-snug text-muted">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* 시장 동향 */}
          <section aria-labelledby="home-trends" className="flex flex-col rounded-2xl border border-rule bg-white p-5 sm:p-7">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="home-trends" className="text-[1.5rem] font-extrabold tracking-[-0.02em]">
                시장 동향
              </h2>
              {trends && (
                <span className="num text-[13px] text-muted">{trends.recentLabel} 기준</span>
              )}
            </div>
            <p className="mt-1.5 text-[15px] leading-relaxed text-muted">
              어떤 원료와 기능성의 신고가 늘고 줄었는지, 소비자 검색과 업계 신고가 어긋나는 곳은 어디인지 매달 정리해요.
            </p>
            {trends && change != null && (
              <p className="num mt-5 text-[15px]">
                최근 3개월 월평균 <b>{fmt(trends.recentMonthlyAvg)}건</b> 신고
                <span className="text-muted"> · 그 전 1년 대비 </span>
                <b className={change >= 0 ? "text-pill" : "text-[#9a3b1d]"}>
                  {change > 0 ? "+" : ""}
                  {change}%
                </b>
              </p>
            )}
            {changes.length > 0 && (
              <>
                <p className="mt-5 text-[13px] font-bold text-muted">이번 달 살펴볼 변화</p>
                <ol className="mt-1.5 divide-y divide-rule border-y border-rule md:grid md:grid-cols-3 md:divide-x md:divide-y-0">
                  {changes.map((c) => (
                    <li key={c.keyword} className="md:px-4 md:first:pl-0 md:last:pr-0">
                      <Link href={c.href} className="group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-3">
                        <span className="min-w-0">
                          <span className="font-bold group-hover:underline group-hover:underline-offset-4">{c.keyword}</span>
                          <span className="num ml-2 text-[13px] text-muted">
                            월 {f1(c.baseAvg)} → {f1(c.recentAvg)}건{c.driver ? ` · ${c.driver.name} 주도` : ""}
                          </span>
                        </span>
                        <span className={`num text-[15px] font-extrabold ${c.delta >= 0 ? "text-pill" : "text-[#9a3b1d]"}`}>
                          {c.pct == null ? (c.delta >= 0 ? "증가" : "감소") : `${c.pct > 0 ? "+" : ""}${c.pct}%`}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </>
            )}
            <div className="pt-6">
              <Link
                href="/trends"
                className="inline-flex min-h-[48px] items-center rounded-lg border-2 border-ink px-5 text-[15px] font-bold transition-colors hover:bg-ink hover:text-white"
              >
                시장 동향 전체 보기
              </Link>
            </div>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
