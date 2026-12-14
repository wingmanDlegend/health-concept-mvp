import Link from "next/link";
import { redirect } from "next/navigation";
import SiteHeader, { SiteFooter } from "@/components/SiteHeader";
import { getTrendsForPage } from "@/lib/trends";
import { getChanges } from "@/lib/changes";
import { getSuggestions, suggestionPeriod } from "@/lib/suggestions";
import SuggestionCards from "@/components/SuggestionCards";
import HomeTrends from "@/components/HomeTrends";
import { getSignals } from "@/lib/market";

export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("ko-KR");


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

  const [{ version, trends }, changes, suggestions, signals] = await Promise.all([
    getTrendsForPage().catch(() => ({ version: null, trends: null, stale: false })),
    getChanges().catch(() => []),
    getSuggestions().catch((e) => (console.error("[home] suggestions", e), [])),
    getSignals().catch(() => []),
  ]);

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
                  placeholder="예: 여성 갱년기 건강을 위한 회화나무 정제"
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
            <div className="mt-6">
              <SuggestionCards items={suggestions} period={suggestionPeriod()} />
            </div>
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

          <HomeTrends trends={trends} signals={signals} changes={changes} />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
