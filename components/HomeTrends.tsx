import Link from "next/link";
import type { Trends } from "@/lib/trends";
import type { Signal } from "@/lib/market";
import type { Change } from "@/lib/changes";

const fmt = (n: number) => n.toLocaleString("ko-KR");
const f1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("ko-KR");
const pct1 = (f: number) => `${(f * 100).toFixed(1)}%`;
const signed = (n: number | null) => (n == null ? "–" : `${n > 0 ? "+" : ""}${n}%`);
const shortMonth = (m: string) => `${m.slice(2, 4)}.${Number(m.slice(5, 7))}월`;

/**
 * 처음 화면의 시장 동향 요약판.
 * 시장 동향 화면의 순서(규모 → 이번 달 변화 → 수요와 공급 → 기능성 → 원료)를 그대로 줄여 보여 주고,
 * 각 묶음에서 시장 동향의 해당 부분으로 이어 준다.
 */
export default function HomeTrends({
  trends,
  signals,
  changes,
}: {
  trends: Trends | null;
  signals: Signal[];
  changes: Change[];
}) {
  if (!trends) {
    return (
      <section aria-labelledby="home-trends" className="rounded-2xl border border-rule bg-white p-5 sm:p-7">
        <h2 id="home-trends" className="text-[1.5rem] font-extrabold tracking-[-0.02em]">
          시장 동향
        </h2>
        <p className="mt-2 text-[15px] text-muted">지금은 집계 자료를 불러오지 못했어요. 잠시 후 새로고침해 주세요.</p>
      </section>
    );
  }
  const t = trends;
  const change = t.baseMonthlyAvg > 0 ? Math.round((t.recentMonthlyAvg / t.baseMonthlyAvg - 1) * 100) : null;
  const months = t.months.filter((m) => m.complete).slice(-15);
  const max = Math.max(...months.map((m) => m.count), 1);

  // 수요와 공급: 검색이 늘어난 원료(기회 후보)와 신고만 늘어난 원료(과열 주의)
  const ahead = signals
    .filter((s) => (s.status === "opportunity" || s.status === "growing") && s.demandPct != null)
    .sort((a, b) => (b.demandPct ?? 0) - (a.demandPct ?? 0))
    .slice(0, 3);
  const hot = signals
    .filter((s) => s.status === "overheated" && (s.hfPct ?? 0) >= 10)
    .sort((a, b) => (b.hfPct ?? 0) - (a.hfPct ?? 0))
    .slice(0, 3);
  const watch = new Set(signals.map((s) => s.keyword));
  const ingredientHref = (name: string) =>
    watch.has(name) ? `/trends/${encodeURIComponent(name)}` : `/analyze?${new URLSearchParams({ q: `${name} 제품`, focus: name })}`;

  const fnMoves = [...t.functions]
    .filter((f) => f.recentCount >= 10)
    .sort((a, b) => b.recentShare - b.baseShare - (a.recentShare - a.baseShare))
    .slice(0, 4);
  const rising = t.risingNutrients.slice(0, 4);

  return (
    <section aria-labelledby="home-trends" className="rounded-2xl border border-rule bg-white p-5 sm:p-7">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="home-trends" className="text-[1.5rem] font-extrabold tracking-[-0.02em]">
          시장 동향
        </h2>
        <span className="num text-[13px] text-muted">
          {t.recentLabel} 신고를 그 전 1년과 비교 · 식약처 신고와 네이버 검색 기준
        </span>
      </div>

      {/* 시장 규모 + 이번 달 변화 */}
      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <p className="text-[13px] font-bold text-muted">건강기능식품 신고 규모</p>
          <p className="num mt-1 text-[15px]">
            최근 3개월 월평균 <b className="text-[1.375rem] font-extrabold">{fmt(t.recentMonthlyAvg)}건</b>
          </p>
          <p className="num text-[13.5px] text-muted">
            그 전 1년 월평균 {fmt(t.baseMonthlyAvg)}건 대비{" "}
            <b className={change != null && change >= 0 ? "text-pill" : "text-[#9a3b1d]"}>{signed(change)}</b> · 최근 3개월 합계{" "}
            {fmt(t.recentTotal)}건
          </p>
          <div
            className="mt-4 flex h-20 items-end gap-[3px]"
            role="img"
            aria-label={months.map((m) => `${m.month} ${m.count}건`).join(", ")}
          >
            {months.map((m, i) => (
              <div
                key={m.month}
                className={`flex-1 rounded-t-[2px] ${i >= months.length - 3 ? "bg-pill" : "bg-[#c4d4cc]"}`}
                style={{ height: `${Math.max((m.count / max) * 100, 3)}%` }}
                title={`${m.month} ${m.count}건`}
              />
            ))}
          </div>
          <p className="num mt-1 flex justify-between text-[11.5px] text-muted">
            <span>{months[0] ? shortMonth(months[0].month) : ""}</span>
            <span>월별 신고 · 진한 막대가 최근 3개월</span>
            <span>{months.at(-1) ? shortMonth(months.at(-1)!.month) : ""}</span>
          </p>
        </div>

        <div>
          <div className="flex items-baseline justify-between">
            <p className="text-[13px] font-bold text-muted">이번 달 살펴볼 변화</p>
            <Link href="/trends#changes" className="text-[13px] font-bold text-pill hover:underline">
              자세히
            </Link>
          </div>
          {changes.length === 0 ? (
            <p className="mt-2 text-[14px] text-muted">이번 달은 크게 움직인 원료가 없어요.</p>
          ) : (
            <ol className="mt-1.5 divide-y divide-rule border-y border-rule">
              {changes.map((c) => (
                <li key={c.keyword}>
                  <Link href={c.href} className="group block py-2.5">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-bold group-hover:underline group-hover:underline-offset-4">{c.keyword}</span>
                      <span className={`num text-[15px] font-extrabold ${c.delta >= 0 ? "text-pill" : "text-[#9a3b1d]"}`}>
                        {c.pct == null ? (c.delta >= 0 ? "증가" : "감소") : signed(c.pct)}
                      </span>
                    </span>
                    <span className="num mt-0.5 block text-[13px] text-muted">
                      신고 월 {f1(c.baseAvg)} → {f1(c.recentAvg)}건 · 검색 {signed(c.demandPct)}
                      {c.driver ? ` · ${c.driver.name}이 이끎` : ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      {/* 수요와 공급 · 기능성 · 원료 */}
      <div className="mt-7 grid gap-6 border-t border-rule pt-6 md:grid-cols-3">
        <div>
          <ColumnHead title="수요와 공급" href="/trends#demand" />
          <p className="mt-0.5 text-[12.5px] text-muted">네이버 검색과 건강기능식품 신고 변화</p>
          {ahead.length > 0 && (
            <>
              <p className="mt-3 text-[12.5px] font-bold text-pill">검색이 늘어난 원료</p>
              <ul className="mt-1 space-y-1.5">
                {ahead.map((s) => (
                  <MiniRow key={s.keyword} href={ingredientHref(s.keyword)} name={s.keyword} right={`검색 ${signed(s.demandPct)}`} sub={`신고 ${signed(s.hfPct)}`} />
                ))}
              </ul>
            </>
          )}
          {hot.length > 0 && (
            <>
              <p className="mt-3 text-[12.5px] font-bold text-[#9a3b1d]">신고만 늘어난 원료 (과열 주의)</p>
              <ul className="mt-1 space-y-1.5">
                {hot.map((s) => (
                  <MiniRow key={s.keyword} href={ingredientHref(s.keyword)} name={s.keyword} right={`신고 ${signed(s.hfPct)}`} sub={`검색 ${signed(s.demandPct)}`} />
                ))}
              </ul>
            </>
          )}
        </div>

        <div>
          <ColumnHead title="기능성 흐름" href="/trends#functions" />
          <p className="mt-0.5 text-[12.5px] text-muted">신고 제품 중 표시 비율이 많이 오른 기능성</p>
          <ul className="mt-3 space-y-1.5">
            {fnMoves.map((f) => {
              const d = (f.recentShare - f.baseShare) * 100;
              return (
                <MiniRow
                  key={f.name}
                  href={`/analyze?q=${encodeURIComponent(`${f.name} 제품`)}`}
                  name={f.name}
                  right={`${d >= 0 ? "+" : ""}${d.toFixed(1)}%p`}
                  sub={`${pct1(f.baseShare)} → ${pct1(f.recentShare)}`}
                />
              );
            })}
          </ul>
        </div>

        <div>
          <ColumnHead title="원료 흐름" href="/trends#ingredients" />
          <p className="mt-0.5 text-[12.5px] text-muted">신고 제품 중 쓰인 비율이 크게 오른 원료</p>
          <ul className="mt-3 space-y-1.5">
            {rising.map((c) => (
              <MiniRow
                key={c.name}
                href={ingredientHref(c.name)}
                name={c.name}
                right={c.isNew ? "신규" : `${(c.recentShare / Math.max(c.baseShare, 0.001)).toFixed(1)}배`}
                sub={`${pct1(c.baseShare)} → ${pct1(c.recentShare)}`}
              />
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-7">
        <Link
          href="/trends"
          className="inline-flex min-h-[48px] items-center rounded-lg border-2 border-ink px-5 text-[15px] font-bold transition-colors hover:bg-ink hover:text-white"
        >
          시장 동향 전체 보기
        </Link>
      </div>
    </section>
  );
}

function ColumnHead({ title, href }: { title: string; href: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <h3 className="text-[16px] font-extrabold">{title}</h3>
      <Link href={href} className="text-[13px] font-bold text-pill hover:underline">
        자세히
      </Link>
    </div>
  );
}

function MiniRow({ href, name, right, sub }: { href: string; name: string; right: string; sub: string }) {
  return (
    <li>
      <Link href={href} className="group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
        <span className="truncate text-[14.5px] font-semibold group-hover:underline group-hover:underline-offset-4">{name}</span>
        <span className="num text-[14px] font-bold">{right}</span>
        <span className="num col-span-2 text-[12px] text-muted">{sub}</span>
      </Link>
    </li>
  );
}
