import type { Trends, ShareChange } from "@/lib/trends";
import type { Signal, Recognition, SignalStatus } from "@/lib/market";
import AnalyzeButton from "./AnalyzeButton";
import Sparkline from "./Sparkline";
import SignalPill, { Delta } from "./SignalPill";
import MonthChanges from "./MonthChanges";
import type { Change } from "@/lib/changes";

const fmt = (n: number) => n.toLocaleString("ko-KR");
const pct1 = (f: number) => `${(f * 100).toFixed(1)}%`;
const shortMonth = (m: string) => `${m.slice(2, 4)}.${Number(m.slice(5, 7))}`;
const monthRange = (ms: string[]) => {
  const [y1, m1] = ms[0].split("-").map(Number);
  const [y2, m2] = ms[ms.length - 1].split("-").map(Number);
  if (ms.length === 1) return `${y1}년 ${m1}월`;
  return y1 === y2 ? `${y1}년 ${m1}~${m2}월` : `${y1}년 ${m1}월~${y2}년 ${m2}월`;
};
const krDateTime = (iso: string) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric",
      hour: "2-digit", minute: "2-digit", hour12: false,
    }).formatToParts(new Date(iso)).map((x) => [x.type, x.value])
  );
  return `${p.year}년 ${p.month}월 ${p.day}일 ${p.hour}:${p.minute}`;
};
const krDate = (d: string) => {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return `${y}년 ${m}월 ${day}일`;
};

export default function TrendBoard({
  trends,
  stale = false,
  signals = [],
  recognitions = [],
  changes = [],
}: {
  trends: Trends | null;
  stale?: boolean;
  signals?: Signal[];
  recognitions?: Recognition[];
  changes?: Change[];
}) {
  if (!trends) {
    return (
      <section id="trends" className="mt-24 scroll-mt-20 border-t-2 border-ink pt-8">
        <h2 className="text-2xl font-extrabold">시장 동향</h2>
        <p className="mt-2 text-sm text-muted">
          데이터베이스 응답이 늦어 시장 동향을 불러오지 못했어요. 컨셉 분석은 그대로 쓸 수 있고, 잠시 후 새로고침하면 다시 보여요.
        </p>
      </section>
    );
  }

  const t = trends;
  const change =
    t.baseMonthlyAvg > 0 ? (t.recentMonthlyAvg - t.baseMonthlyAvg) / t.baseMonthlyAvg : 0;
  const incomplete = t.months.filter((m) => !m.complete).map((m) => m.month);

  return (
    <section id="trends" aria-labelledby="trend-h" className="mt-16 scroll-mt-20 border-t-2 border-ink pt-8 sm:mt-20">
      <h2
        id="trend-h"
        className="text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em] sm:text-[2.25rem]"
      >
        시장 동향
      </h2>
      {stale && (
        <p role="status" className="mt-3 inline-block rounded-md bg-capsule/20 px-2.5 py-1 text-xs font-semibold text-[#7a5208]">
          지금은 최신 자료를 확인하지 못해, 마지막으로 집계한 자료를 보여 드리고 있어요.
        </p>
      )}
      <p className="num mt-3 max-w-prose text-[15px] leading-relaxed text-muted">
        {t.recentLabel}에 신고된 건강기능식품 {fmt(t.recentTotal)}건을 그 전 1년과
        비교했어요. 밑줄 친 원료·기능성을 누르면 그 내용으로 바로 분석해요.
      </p>

      <MonthChanges changes={changes} />

      <h3 className="mt-16 text-[1.25rem] font-extrabold tracking-[-0.01em] sm:text-[1.375rem]">전체 신고 흐름</h3>
      <MonthlyChart trends={t} change={change} />

      <div className="mt-16 grid gap-x-14 gap-y-16 md:grid-cols-2">
        <Block
          title="신고 비중이 늘어난 원료"
          note="이 원료가 들어간 제품의 비율이 그 전 1년보다 크게 오른 순서예요"
        >
          <ol className="divide-y divide-rule">
            {t.risingNutrients.map((c) => (
              <li key={c.name} className="num grid grid-cols-[minmax(0,1fr)_auto_4.5rem] items-baseline gap-3 py-2.5">
                <AnalyzeButton query={c.name} className="truncate">{c.name}</AnalyzeButton>
                <span className="text-right text-sm text-muted">
                  {pct1(c.baseShare)} → <b className="text-ink">{pct1(c.recentShare)}</b>
                </span>
                <span className="text-right text-sm font-bold text-pill">
                  {c.isNew ? "신규" : `${(c.recentShare / Math.max(c.baseShare, 0.001)).toFixed(1)}배`}
                </span>
              </li>
            ))}
          </ol>
        </Block>

        <Block
          title="많이 신고된 기능성"
          note="최근 3개월 신고 제품의 기능성 표시 비율이에요. 괄호는 그 전 1년 대비 %p 변화예요"
        >
          <ShareBars items={t.functions.slice(0, 8)} withDelta />
        </Block>

        <Block
          title="자주 쓰인 원료"
          note="최근 3개월 기준이에요. 종합비타민에 기본으로 들어가는 비타민·미네랄은 뺐어요"
        >
          <ShareBars items={t.topNutrients.slice(0, 8)} />
        </Block>

        <Block
          title="신고가 많은 제조사"
          note="최근 3개월 신고 건수예요. 공장별 신고는 회사 단위로 합쳤어요"
        >
          <ol className="divide-y divide-rule">
            {t.makers.map((m) => (
              <li key={m.name} className="num flex items-baseline justify-between gap-3 py-2.5">
                <span className="font-semibold">{m.name}</span>
                <span className="text-sm text-muted">{fmt(m.count)}건</span>
              </li>
            ))}
          </ol>
        </Block>
      </div>

      {signals.length > 0 && <DemandSupply signals={signals} />}
      {recognitions.length > 0 && <TopRecognitions rows={recognitions} />}

      <div className="mt-16">
        <h3 className="text-xl font-extrabold">최근 신고 제품</h3>
        <p className="mt-1 text-sm text-muted">신고일이 최근인 순서예요.</p>
        <ul className="mt-4 border-t-2 border-ink">
          {t.latest.map((p) => (
            <li
              key={p.id}
              className="num grid gap-1 border-b border-rule py-3.5 sm:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,14rem)] sm:items-baseline sm:gap-5"
            >
              <span className="text-sm text-muted">{p.date.slice(2).replace(/-/g, ".")}</span>
              <span>
                <span className="font-bold">{p.name}</span>
                {p.tags.length > 0 && (
                  <span className="ml-2 text-sm text-muted">{p.tags.join(", ")}</span>
                )}
              </span>
              <span className="text-sm text-muted sm:text-right">{p.manufacturer}</span>
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-10 max-w-prose text-xs leading-relaxed text-muted">
        자료: 식약처 건강기능식품 품목제조신고(오픈API)·일반식품 품목제조보고·고시형 원료 기준·기능성 원료인정현황, 네이버
        검색어 트렌드. 자료 기준: {t.collectedAt ? `${krDateTime(t.collectedAt)} 수집분까지, ` : ""}가장 최근
        신고일 {krDate(t.dataThrough)}.
        {incomplete.length > 0 &&
          ` ${monthRange(incomplete)} 신고분은 아직 다 들어오지 않아 비교에서 뺐어요.`}{" "}
        전량수출용 제품은 제외했고, 원료는 표시된 기능·지표성분 기준이에요. 신고는 출시
        계획을 뜻할 뿐 실제 판매 여부와는 다를 수 있어요.
      </p>
    </section>
  );
}

function MonthlyChart({ trends, change }: { trends: Trends; change: number }) {
  const max = Math.max(...trends.months.map((m) => m.count), 1);
  const up = change >= 0;
  return (
    <figure className="mt-10">
      <figcaption className="num text-lg font-bold leading-snug sm:text-xl">
        최근 3개월 월평균 {fmt(trends.recentMonthlyAvg)}건 신고, 그 전 1년(월{" "}
        {fmt(trends.baseMonthlyAvg)}건)보다 {Math.abs(Math.round(change * 100))}%{" "}
        {up ? "많아요" : "적어요"}
      </figcaption>
      <div
        className="mt-6 flex h-40 items-end gap-1 sm:h-48 sm:gap-2"
        role="img"
        aria-label={trends.months
          .map((m) => `${shortMonth(m.month)} ${m.count}건${m.complete ? "" : "(집계 중)"}`)
          .join(", ")}
      >
        {trends.months.map((m, i) => {
          const recent = m.complete && i >= lastCompleteIndex(trends) - 2;
          return (
            <div key={m.month} className="flex h-full flex-1 flex-col justify-end">
              <span className="num mb-1 hidden text-center text-[11px] text-muted sm:block">
                {m.count}
              </span>
              <div
                className={
                  !m.complete
                    ? "border border-dashed border-muted bg-transparent"
                    : recent
                      ? "bg-pill"
                      : "bg-[#b9cbc3]"
                }
                style={{ height: `${Math.max((m.count / max) * 100, 2)}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-1 sm:gap-2">
        {trends.months.map((m) => (
          <span key={m.month} className="num flex-1 text-center text-[10px] text-muted sm:text-xs">
            {shortMonth(m.month)}
          </span>
        ))}
      </div>
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
        <span><i className="mr-1.5 inline-block h-2.5 w-2.5 bg-pill align-middle" />최근 3개월</span>
        <span><i className="mr-1.5 inline-block h-2.5 w-2.5 bg-[#b9cbc3] align-middle" />그 전</span>
        <span><i className="mr-1.5 inline-block h-2.5 w-2.5 border border-dashed border-muted align-middle" />집계 중</span>
      </p>
    </figure>
  );
}

function lastCompleteIndex(t: Trends) {
  let idx = -1;
  t.months.forEach((m, i) => {
    if (m.complete) idx = i;
  });
  return idx;
}

function Block({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h3 className="text-xl font-extrabold">{title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-muted">{note}</p>
      <div className="mt-4 border-t-2 border-ink">{children}</div>
    </div>
  );
}

function ShareBars({ items, withDelta = false }: { items: ShareChange[]; withDelta?: boolean }) {
  const max = Math.max(...items.map((i) => i.recentShare), 0.01);
  return (
    <ol className="divide-y divide-rule">
      {items.map((c) => {
        const delta = (c.recentShare - c.baseShare) * 100;
        return (
          <li key={c.name} className="num grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 py-2.5">
            <AnalyzeButton query={c.name} className="truncate">
              {c.name}
            </AnalyzeButton>
            <div className="h-2 bg-[#e3e9e5]">
              <div className="h-full bg-pill" style={{ width: `${(c.recentShare / max) * 100}%` }} />
            </div>
            <span className="w-24 text-right text-sm">
              <b>{pct1(c.recentShare)}</b>
              {withDelta && (
                <span className={delta >= 0 ? "text-pill" : "text-muted"}>
                  {" "}({delta >= 0 ? "+" : ""}{delta.toFixed(1)})
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const ORDER: Record<SignalStatus, number> = { opportunity: 0, growing: 1, overheated: 2, steady: 3, cooling: 4 };

function DemandSupply({ signals }: { signals: Signal[] }) {
  const rows = signals
    .filter((s) => s.demandPct != null && s.series.length > 0)
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || (b.demandPct ?? 0) - (a.demandPct ?? 0))
    .slice(0, 12);
  if (rows.length === 0) return null;
  const last = rows[0].series[rows[0].series.length - 1]?.m;
  return (
    <div className="mt-16">
      <h3 className="text-xl font-extrabold">수요와 공급 신호</h3>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">
        소비자가 찾는 정도(네이버 검색)와 업계가 내놓는 정도(건강기능식품·일반식품 신고)를 원료별로 나란히 봤어요.
        최근 3개월{last ? `(~${last.replace("-", ".")})` : ""}과 그 전 12개월 월평균을 비교해요. 검색은 늘었는데 신고가
        따라오지 못한 원료가 기회 후보예요.
      </p>
      <div className="mt-4 overflow-x-auto border-t-2 border-ink">
        <table className="num w-full min-w-[640px] border-collapse text-[15px]">
          <thead>
            <tr className="border-b border-rule text-left text-xs font-bold text-muted">
              <th scope="col" className="py-2 pr-3">원료</th>
              <th scope="col" className="py-2 pr-3">검색 추이 (24개월)</th>
              <th scope="col" className="py-2 pr-3 text-right">검색 관심</th>
              <th scope="col" className="py-2 pr-3 text-right">건기식 신고</th>
              <th scope="col" className="py-2 pr-3 text-right">일반식품 신고</th>
              <th scope="col" className="py-2 text-right">판단</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.keyword} className="border-b border-rule">
                <th scope="row" className="py-2.5 pr-3 text-left">
                  <AnalyzeButton query={s.keyword}>{s.keyword}</AnalyzeButton>
                </th>
                <td className="py-2.5 pr-3">
                  <Sparkline values={s.series.map((p) => p.v)} width={110} height={28} label={`${s.keyword} 검색 추이`} />
                </td>
                <td className="py-2.5 pr-3 text-right"><Delta value={s.demandPct} strong /></td>
                <td className="py-2.5 pr-3 text-right">
                  <span className="text-muted">월 {s.hfRecent.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}</span>{" "}
                  <Delta value={s.hfPct} />
                </td>
                <td className="py-2.5 pr-3 text-right">
                  <span className="text-muted">월 {s.gfRecent.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}</span>{" "}
                  <Delta value={s.gfPct} />
                </td>
                <td className="py-2.5 text-right"><SignalPill status={s.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        일반식품은 원재료에 해당 원료가 들어간 제품 수라 첨가물 용도도 일부 섞일 수 있어요. 검색 관심은 네이버 통합검색 기준이에요.
      </p>
    </div>
  );
}

function TopRecognitions({ rows }: { rows: Recognition[] }) {
  return (
    <div className="mt-16">
      <h3 className="text-xl font-extrabold">많이 쓰인 개별인정형 원료</h3>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">
        특정 업체가 식약처에서 따로 인정받은 기능성 원료 중, 최근 1년 신고 제품에 많이 쓰인 순서예요. 원료를 쓰려면 인정
        업체에서 공급받아야 해요.
      </p>
      <ol className="mt-4 divide-y divide-rule border-t-2 border-ink">
        {rows.map((r) => (
          <li key={`${r.recognition_no}-${r.company}`} className="num grid gap-1 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,13rem)_auto] sm:items-baseline sm:gap-5">
            <span className="font-semibold">
              {r.material}
              <span className="ml-2 text-xs font-normal text-muted">
                제{r.recognition_no}호{r.recognized_on ? ` · ${r.recognized_on.slice(0, 7).replace("-", ".")} 인정` : ""}
              </span>
            </span>
            <span className="text-sm text-muted">{r.company}</span>
            <span className="text-sm sm:text-right">
              <b>{r.products_12m}개</b> <span className="text-muted">제품 · 제조사 {r.makers}곳</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
