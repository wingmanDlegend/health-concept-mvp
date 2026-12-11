import Analyzer from "@/components/Analyzer";
import TrendBoard from "@/components/TrendBoard";
import { getTrends } from "@/lib/trends";

// 동향 집계는 한 시간마다 새로 만든다. 수집기가 DB 를 갱신하면 늦어도 한 시간 뒤 반영된다.
export const revalidate = 3600;

export default async function Page() {
  const trends = await getTrends();

  return (
    <div className="min-h-screen">
      <header className="border-b border-rule">
        <div className="mx-auto flex max-w-5xl items-baseline justify-between gap-4 px-5 py-4 sm:px-8">
          <span className="text-[15px] font-extrabold tracking-tight">
            건기식 컨셉 분석기
          </span>
          <span className="hidden text-xs text-muted sm:inline">
            식약처 건강기능식품 DB 약 44,000건 기준
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-24 sm:px-8">
        <Analyzer trending={trends?.risingNutrients.slice(0, 4).map((c) => c.name) ?? []} />
        <TrendBoard trends={trends} />
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto max-w-5xl px-5 py-6 text-xs leading-relaxed text-muted sm:px-8">
          자료: 식품안전나라 건강기능식품 품목제조신고·원료 공개자료(식품의약품안전처).
          제품 개발 리서치용 도구이며, 의학적·규제적 판단을 대신하지 않습니다.
        </div>
      </footer>
    </div>
  );
}
