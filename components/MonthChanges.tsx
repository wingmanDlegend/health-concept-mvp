import type { Change } from "@/lib/changes";

const f1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("ko-KR");

/** 시장 동향 첫 화면: 이번 달 살펴볼 변화 3개 */
export default function MonthChanges({ changes }: { changes: Change[] }) {
  if (changes.length === 0) return null;
  const w = changes[0].window;
  return (
    <section aria-labelledby="chg-h" className="mt-8">
      <h3 id="chg-h" className="text-[1.25rem] font-extrabold tracking-[-0.01em] sm:text-[1.375rem]">
        이번 달 살펴볼 변화 {changes.length}개
      </h3>
      <p className="num mt-1 max-w-prose text-sm text-muted">
        관심 원료 42개의 건강기능식품 신고를 최근 3개월({w.recentLabel})과 그 전 12개월({w.baseLabel}) 월평균으로 비교했어요.
        숫자는 해당 원료가 든 제품 수예요.
      </p>
      <ol className="mt-5 grid gap-4 lg:grid-cols-3">
        {changes.map((c) => {
          const up = c.delta >= 0;
          return (
            <li key={c.keyword} className="flex flex-col rounded-xl border border-rule bg-white p-4 sm:p-5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-[18px] font-extrabold">{c.keyword}</p>
                <span className={`num text-[15px] font-extrabold ${up ? "text-pill" : "text-[#9a3b1d]"}`}>
                  {c.pct == null ? (up ? "신규 증가" : "감소") : `${c.pct > 0 ? "+" : ""}${c.pct}%`}
                </span>
              </div>
              <p className="num mt-1 text-[14px]">
                월평균 {f1(c.baseAvg)}건 → <b>{f1(c.recentAvg)}건</b>
                <span className="text-muted"> (최근 3개월 {c.recentN}건)</span>
              </p>
              <p className="num text-[13px] text-muted">
                검색 관심 {c.demandPct == null ? "자료 부족" : `${c.demandPct > 0 ? "+" : ""}${c.demandPct}%`} (같은 기간, 네이버)
              </p>

              <table className="num mt-3 w-full border-collapse text-[13px]">
                <caption className="sr-only">{c.keyword} 제품군별 월평균 신고</caption>
                <thead>
                  <tr className="border-b border-rule text-left text-muted">
                    <th className="py-1 font-bold">제품군</th>
                    <th className="py-1 text-right font-bold">그 전</th>
                    <th className="py-1 text-right font-bold">최근</th>
                  </tr>
                </thead>
                <tbody>
                  {c.segments.map((s) => (
                    <tr key={s.name} className={`border-b border-rule ${c.driver?.name === s.name ? "font-bold" : ""}`}>
                      <td className="py-1">
                        {s.name}
                        {c.driver?.name === s.name && <span className="ml-1 text-[11px] text-pill">변화 주도</span>}
                      </td>
                      <td className="py-1 text-right">{f1(s.baseAvg)}</td>
                      <td className="py-1 text-right">{f1(s.recentAvg)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <p className="mt-3 flex-1 text-[14px] leading-relaxed">
                <span className="block text-[12.5px] font-bold text-muted">다음에 조사할 질문</span>
                {c.question}
              </p>
              <a
                href={c.href}
                className="mt-4 inline-flex min-h-[40px] items-center justify-center rounded-lg border border-ink px-4 text-sm font-bold text-ink transition-colors hover:bg-ink hover:text-white"
              >
                관련 제품과 방향 보기
              </a>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
