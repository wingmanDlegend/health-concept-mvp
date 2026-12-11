import Analyzer from "@/components/Analyzer";
import TrendBoard from "@/components/TrendBoard";
import { getDataVersion, getTrends } from "@/lib/trends";

// 페이지는 열릴 때마다 새로 그린다. 무거운 동향 집계는 데이터가 바뀌었을 때만 다시 한다 (lib/trends.ts).
export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("ko-KR");

export default async function Page() {
  const version = await getDataVersion();
  const trends = version ? await getTrends(version) : null;

  return (
    <div className="min-h-screen">
      <header className="border-b border-rule">
        <div className="mx-auto flex max-w-5xl items-baseline justify-between gap-4 px-5 py-4 sm:px-8">
          <span className="text-[15px] font-extrabold tracking-tight">
            건기식 컨셉 분석기
          </span>
          <span className="hidden text-xs text-muted sm:inline">
            {version
              ? `식약처 건강기능식품 DB ${fmt(version.total)}건 기준`
              : "식약처 건강기능식품 DB 기준"}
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
