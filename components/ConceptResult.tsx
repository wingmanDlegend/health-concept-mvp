"use client";

import { useEffect, useMemo, useState } from "react";
import type { Analysis, Concept, Decision, ProductCard } from "@/lib/competition";
import type { Narrative, PlanSheet, ConceptNarrative } from "@/lib/narrative";
import { conceptFacts, narrativeFacts } from "@/lib/facts";
import Sparkline from "./Sparkline";

/* ───────── 표기 도우미 ───────── */

const fmt = (n: number) => n.toLocaleString("ko-KR");
const ratio = (r: { n: number; of: number }) => `${fmt(r.n)}/${fmt(r.of)}개`;
const pctOf = (r: { n: number; of: number }) => (r.of ? Math.round((r.n / r.of) * 100) : 0);
const ym = (d: string | null) => (d ? d.slice(0, 7).replace("-", ".") : "");

const btnGhost =
  "inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rule bg-white px-4 text-sm font-bold text-ink transition-colors hover:border-ink";
const btnPrimary =
  "inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-pill px-4 text-sm font-bold text-white transition-colors hover:bg-[#174a3c] disabled:opacity-50";

function AiTag() {
  return (
    <span
      title="AI가 아래 사실을 바탕으로 쓴 제안이에요. 데이터로 확인된 값이 아니에요."
      className="ml-1 inline-block rounded bg-[#fbeed3] px-1 py-px align-middle text-[10.5px] font-bold text-[#7a5310]"
    >
      AI 제안
    </span>
  );
}

function EvidenceBadge({ level }: { level: Concept["evidence"] }) {
  const cls =
    level === "높음" ? "bg-[#e4efe9] text-pill" : level === "중간" ? "bg-[#eef0e6] text-[#4f5a24]" : "bg-[#f3ece8] text-[#7a3d22]";
  return <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[12px] font-bold ${cls}`}>근거 {level}</span>;
}

function NextBadge({ next }: { next: Decision["next"] }) {
  const cls =
    next === "시제품 개발 검토"
      ? "bg-pill text-white"
      : next === "고객 반응 검증"
        ? "bg-[#e4efe9] text-pill"
        : "bg-[#efeae0] text-[#5b4a22]";
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[12.5px] font-bold ${cls}`}>{next}</span>;
}

function SectionHead({ id, title, note }: { id: string; title: string; note?: string }) {
  return (
    <div className="border-b border-ink pb-2">
      <h3 id={id} className="text-[1.25rem] font-extrabold tracking-[-0.01em] sm:text-[1.375rem]">
        {title}
      </h3>
      {note && <p className="mt-1 max-w-prose text-sm text-muted">{note}</p>}
    </div>
  );
}

function signalText(c: Concept) {
  const s = `신고 최근 12개월 ${c.supply.last12}건 (그 전 ${c.supply.prev12}건)`;
  if (!c.demand) return { supply: s, demand: "검색 자료를 받지 못했어요" };
  if (c.demand.kind !== "concept")
    return { supply: s, demand: "콘셉트 전용 검색어 없음 — 원료 일반 검색은 고객 수요로 쓰지 않아요" };
  return {
    supply: s,
    demand:
      c.demand.pct == null
        ? `'${c.demand.keywords[0]}' 검색량이 적어 추세 판단 어려움`
        : `'${c.demand.keywords[0]}' 검색 최근 3개월 ${c.demand.pct > 0 ? "+" : ""}${c.demand.pct}%`,
  };
}

/* ───────── 본문 ───────── */

export default function ConceptResult({
  data,
  carried,
  onCopy,
  onReset,
  onClearCarried,
}: {
  data: Analysis;
  carried: { focus?: string; seg?: string; from?: string } | null;
  onCopy: () => void;
  onReset: () => void;
  onClearCarried: () => void;
}) {
  const ordered = useMemo(() => {
    const rank = new Map(data.decisions.map((d) => [d.conceptId, d.rank]));
    return [...data.concepts].sort((a, b) => (rank.get(a.id) ?? 9) - (rank.get(b.id) ?? 9));
  }, [data]);
  const [selected, setSelected] = useState<string | null>(ordered[0]?.id ?? null);
  const [narr, setNarr] = useState<Narrative | null>(null);
  const [narrState, setNarrState] = useState<"idle" | "loading" | "done" | "error">("idle");

  // AI 서술은 누를 때만 만든다 (토큰 절약). 새 분석이 오면 다시 비운다.
  useEffect(() => {
    setNarr(null);
    setNarrState("idle");
  }, [data]);

  async function loadNarrative() {
    if (narrState === "loading" || data.concepts.length === 0) return;
    setNarrState("loading");
    try {
      const r = await fetch("/api/narrative", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ facts: narrativeFacts(data) }),
      });
      if (!r.ok) throw new Error(String(r.status));
      const b = await r.json();
      // AI가 내부 번호(c1 등)로 부른 경우 방향 이름으로 바꾼다
      const labels = new Map(data.concepts.map((c) => [c.id, c.label]));
      const fix = (t: string) =>
        t.replace(/\(?\b(c\d)\b\)?(\s*콘셉트)?/g, (m, id) => (labels.has(id) ? `'${labels.get(id)}'` : m)).replace(/''+/g, "'");
      const n: Narrative = b.narrative;
      setNarr({
        concepts: n.concepts.map((c) => ({
          ...c,
          oneLiner: fix(c.oneLiner),
          customer: fix(c.customer),
          buyReason: fix(c.buyReason),
          differentiation: fix(c.differentiation),
          changeSpec: fix(c.changeSpec),
          market: c.market
            ? {
                ...c.market,
                reason: fix(c.market.reason),
                size: fix(c.market.size),
                growth: fix(c.market.growth),
                competition: fix(c.market.competition),
                risk: fix(c.market.risk),
                check: fix(c.market.check),
              }
            : null,
        })),
        decision: n.decision
          ? { whyNow: fix(n.decision.whyNow), counter: fix(n.decision.counter), changeIf: fix(n.decision.changeIf) }
          : null,
      });
      setNarrState("done");
    } catch {
      setNarrState("error");
    }
  }

  const nOf = (id: string): ConceptNarrative | undefined => narr?.concepts.find((c) => c.id === id);
  const sel = ordered.find((c) => c.id === selected) ?? null;
  const { scope, counts } = data;

  return (
    <article aria-labelledby="result-h" className="mt-12 sm:mt-16">
      <header className="flex flex-col gap-4 border-b border-rule pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="truncate text-sm text-muted">&ldquo;{scope.idea}&rdquo; 분석 결과</p>
          <h2 id="result-h" className="mt-1 text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em] sm:text-[2.25rem]">
            내 아이디어에서 검토할 제품 방향
          </h2>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={onCopy} className={btnGhost}>
            링크 복사
          </button>
          <button type="button" onClick={onReset} className={btnGhost}>
            새로 분석
          </button>
        </div>
      </header>

      {/* ── 1. 분석 범위 ── */}
      <section aria-labelledby="scope-h" className="mt-6 rounded-xl border border-rule bg-white">
        <h3 id="scope-h" className="sr-only">
          분석 범위
        </h3>
        <dl className="grid gap-x-6 gap-y-4 p-4 sm:grid-cols-[9.5rem_1fr] sm:p-5">
          <dt className="text-[13px] font-bold text-muted">대상</dt>
          <dd className="text-[15px]">
            {scope.target.label ?? "정하지 않음"}
            {scope.target.gender && (
              <span className="ml-2 text-sm text-muted">
                ({scope.target.gender === "female" ? "남성 전용 제품 제외" : "여성 전용 제품 제외"})
              </span>
            )}
          </dd>

          {scope.need.userPhrase && (
            <>
              <dt className="text-[13px] font-bold text-muted">내가 쓴 표현</dt>
              <dd className="text-[15px]">
                &ldquo;{scope.need.userPhrase}&rdquo;
                {data.userPhraseFound && (
                  <span className="ml-2 text-sm text-muted">
                    식약처 기능성 원문에 이 표현이 있는 제품 {ratio(data.userPhraseFound)}
                    {data.userPhraseFound.n === 0 && " — 이 말 그대로 표시한 제품은 없어요. 표시할 때는 아래 원문 표현을 참고하세요"}
                  </span>
                )}
              </dd>
            </>
          )}

          <dt className="text-[13px] font-bold text-muted">확인된 기능성 원문</dt>
          <dd>
            {data.officialClaims.length === 0 ? (
              <span className="text-[15px] text-muted">
                {scope.need.functionTags.length ? scope.need.functionTags.join(", ") : "기능성으로 좁히지 않았어요 (원료 기준)"}
              </span>
            ) : (
              <ul className="space-y-1">
                {data.officialClaims.map((c) => (
                  <li key={c.text} className="text-[15px]">
                    &ldquo;{c.text}&rdquo; <span className="num text-sm text-muted">{ratio(c)}</span>
                  </li>
                ))}
              </ul>
            )}
          </dd>

          {scope.ingredientFocus.length > 0 && (
            <>
              <dt className="text-[13px] font-bold text-muted">기준 원료</dt>
              <dd className="text-[15px]">{scope.ingredientFocus.join(", ")}</dd>
            </>
          )}

          {scope.conditions.length > 0 && (
            <>
              <dt className="text-[13px] font-bold text-muted">명시한 조건</dt>
              <dd className="text-[15px]">{scope.conditions.join(", ")}</dd>
            </>
          )}

          {carried && (carried.focus || carried.seg || carried.from) && (
            <>
              <dt className="text-[13px] font-bold text-muted">시장 동향에서 이어 온 조건</dt>
              <dd className="text-[15px]">
                {[carried.focus, carried.seg === "single" ? "단일형만" : carried.seg === "complex" ? "복합형만" : null, carried.from ? `${ym(carried.from)} 이후 신고` : null]
                  .filter(Boolean)
                  .join(" · ")}
                <button type="button" onClick={onClearCarried} className="ml-3 text-sm font-bold text-pill underline underline-offset-4">
                  조건 없이 다시 분석
                </button>
              </dd>
            </>
          )}

          {scope.exploreKeywords.length > 0 && (
            <>
              <dt className="text-[13px] font-bold text-muted">탐색어</dt>
              <dd className="text-sm text-muted">
                {scope.exploreKeywords.join(", ")} — 넓게 찾아보는 말이라 직접 경쟁군을 정하는 기준으로 쓰지 않아요.
              </dd>
            </>
          )}
        </dl>

        <div className="border-t border-rule px-4 py-4 sm:px-5">
          <ol className="num flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[15px]">
            <li>
              넓은 검색 결과 <b>{fmt(counts.searchResults)}개</b>
            </li>
            <li aria-hidden="true" className="text-muted">
              →
            </li>
            <li>
              직접 경쟁군 <b>{fmt(counts.direct)}개</b>
            </li>
            <li aria-hidden="true" className="text-muted">
              →
            </li>
            <li>
              원료 분석 표본 <b>{fmt(counts.sample)}개</b>
              <span className="ml-1 text-sm text-muted">
                {counts.capped ? "(최근 신고 순으로 상한까지)" : "(직접 경쟁군 전체)"}
              </span>
            </li>
          </ol>
          <p className="mt-1 text-sm text-muted">
            아래 모든 비율은 분모를 함께 적었어요. 시장 전체 비교는 식약처 목록에 있는 국내 제품 기준이에요.
          </p>
          {data.excluded.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-bold text-pill">
                직접 경쟁군에서 뺀 제품 {fmt(data.excluded.reduce((a, e) => a + e.n, 0))}개 보기
              </summary>
              <ul className="mt-2 space-y-1.5 text-sm">
                {data.excluded.map((e) => (
                  <li key={e.reason}>
                    <b className="num">{fmt(e.n)}개</b> {e.reason}
                    <span className="text-muted"> — 예: {e.examples.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </section>

      {/* ── 2. 검토할 제품 방향 ── */}
      <section aria-labelledby="dir-h" className="mt-12">
        <SectionHead
          id="dir-h"
          title={ordered.length ? `검토할 제품 방향 ${ordered.length}가지` : "검토할 제품 방향"}
          note={
            ordered.length
              ? "실제 신고 제품을 핵심 원료로 묶은 방향이에요. 행을 누르면 분류 근거, 직접 경쟁 품목, 제품 사양을 볼 수 있어요."
              : undefined
          }
        />
        {ordered.length === 0 ? (
          <p className="mt-4 max-w-prose text-[15px]">
            직접 경쟁군이 {fmt(counts.direct)}개뿐이라 방향을 나눌 만큼 근거가 없어요. 대상이나 기능을 조금 넓혀 다시 적어
            보세요.
          </p>
        ) : (
          <>
            <AiPanel state={narrState} onLoad={loadNarrative} />
            <div className="mt-3 overflow-x-auto rounded-xl border border-rule bg-white">
              <table className="w-full min-w-[920px] border-collapse text-left text-[14px]">
                <thead>
                  <tr className="border-b border-rule text-[12.5px] text-muted">
                    <th scope="col" className="w-[22%] px-3 py-2.5 font-bold">제품 콘셉트</th>
                    <th scope="col" className="w-[18%] px-3 py-2.5 font-bold">주요 고객과 구매 이유</th>
                    <th scope="col" className="w-[16%] px-3 py-2.5 font-bold">대표 제품</th>
                    <th scope="col" className="w-[18%] px-3 py-2.5 font-bold">최근 시장 신호</th>
                    <th scope="col" className="w-[18%] px-3 py-2.5 font-bold">가장 유력한 차별화 지점</th>
                    <th scope="col" className="w-[8%] px-3 py-2.5 font-bold">근거 수준</th>
                  </tr>
                </thead>
                <tbody>
                  {ordered.map((c) => {
                    const n = nOf(c.id);
                    const sig = signalText(c);
                    const active = c.id === selected;
                    return (
                      <tr
                        key={c.id}
                        onClick={() => setSelected(c.id)}
                        className={`cursor-pointer border-b border-rule align-top last:border-b-0 ${active ? "bg-[#eef5f1]" : "hover:bg-paper/60"}`}
                      >
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            aria-expanded={active}
                            aria-controls="concept-detail"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelected(c.id);
                            }}
                            className="text-left font-bold text-ink underline-offset-4 hover:underline"
                          >
                            {c.label}
                          </button>
                          <p className="num mt-0.5 text-[12.5px] text-muted">직접 경쟁군 중 {ratio(c.size)}</p>
                          {n?.market && (
                            <p className="mt-1">
                              <VerdictBadge v={n.market.verdict} />
                            </p>
                          )}
                          {n?.oneLiner && (
                            <p className="mt-1.5 leading-snug">
                              {n.oneLiner}
                              <AiTag />
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3 leading-snug">
                          {n ? (
                            <>
                              <b>{n.customer}</b> {n.buyReason}
                              <AiTag />
                            </>
                          ) : (
                            <span className="text-muted">{c.functionTags.map((t) => `${t.name} ${pctOf(t.used)}%`).join(", ")}</span>
                          )}
                        </td>
                        <td className="px-3 py-3 leading-snug">
                          {c.representative.name}
                          <p className="mt-0.5 text-[12.5px] text-muted">
                            {c.representative.manufacturer} · {ym(c.representative.registeredAt)}
                          </p>
                        </td>
                        <td className="num px-3 py-3 leading-snug">
                          <p>{sig.supply}</p>
                          <p className="mt-1 text-[13px] text-muted">{sig.demand}</p>
                        </td>
                        <td className="px-3 py-3 leading-snug">
                          {n?.differentiation ? (
                            <>
                              {n.differentiation}
                              <AiTag />
                            </>
                          ) : (
                            <span>{c.differentiation[0] ?? "뚜렷한 빈자리를 찾지 못했어요"}</span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <EvidenceBadge level={c.evidence} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {data.unclassified > 0 && (
              <p className="num mt-2 text-[13px] text-muted">
                직접 경쟁군 {fmt(counts.direct)}개 중 {fmt(data.unclassified)}개는 어느 방향에도 묶이지 않았어요 (특징 원료가 없거나 너무 드문 조합).
              </p>
            )}
          </>
        )}
      </section>

      {sel && (
        <ConceptDetail key={sel.id} c={sel} n={nOf(sel.id)} idea={scope.idea} narrState={narrState} onLoad={loadNarrative} marketLast12={data.marketLast12} />
      )}

      {data.decisions.length > 0 && (
        <DecisionSection data={data} ordered={ordered} narr={narr} narrState={narrState} onLoad={loadNarrative} />
      )}

      {sel && <PlanSection key={`plan-${sel.id}`} data={data} c={sel} />}

      {(data.characteristic.length > 0 || data.pairs.length > 0) && <CharacteristicSection data={data} />}

      <section aria-labelledby="gap-h" className="mt-14">
        <SectionHead id="gap-h" title="데이터 한계와 더 넣을 자료" />
        <ul className="mt-4 space-y-3">
          {data.dataGaps.map((g) => (
            <li key={g.data} className="max-w-prose">
              <p className="text-[15px] font-bold">{g.data}</p>
              <p className="text-[14.5px] text-muted">{g.decision}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 max-w-prose text-[13px] text-muted">
          지금 화면에는 판매량, 리뷰, 성공 확률을 넣지 않았어요. 신고 자료는 식약처 품목제조신고, 검색 추이는 네이버 데이터랩 기준이에요.
        </p>
      </section>
    </article>
  );
}

/* ───────── 시장성 ───────── */

function VerdictBadge({ v }: { v: "높음" | "보통" | "낮음" | "판단 보류" }) {
  const cls =
    v === "높음" ? "bg-pill text-white" : v === "보통" ? "bg-[#e4efe9] text-pill" : v === "낮음" ? "bg-[#f3ece8] text-[#7a3d22]" : "bg-[#efeae0] text-[#5b4a22]";
  return <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[12px] font-bold ${cls}`}>시장성 {v}</span>;
}

function MarketBlock({
  c,
  n,
  narrState,
  onLoad,
  marketLast12,
}: {
  c: Concept;
  n?: ConceptNarrative;
  narrState: "idle" | "loading" | "done" | "error";
  onLoad: () => void;
  marketLast12: number | null;
}) {
  const sp = c.supply.prev12 ? Math.round((c.supply.last12 / c.supply.prev12 - 1) * 100) : null;
  const d = c.demand;
  const m = n?.market;
  const metric = (label: string, value: string, sub?: string) => (
    <div className="rounded-lg bg-paper/70 p-3">
      <p className="text-[12.5px] font-bold text-muted">{label}</p>
      <p className="num mt-0.5 text-[17px] font-extrabold">{value}</p>
      {sub && <p className="num mt-0.5 text-[12px] text-muted">{sub}</p>}
    </div>
  );
  return (
    <div className="mt-6">
      <h4 className="text-[16px] font-extrabold">이 방향, 시장에서 통할까?</h4>
      <p className="mt-0.5 text-[13px] text-muted">판매액 자료가 없어 신고·제조사·검색으로 규모와 성장성을 가늠해요.</p>

      <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {metric(
          "시장 규모 (신고)",
          `최근 12개월 ${fmt(c.supply.last12)}건`,
          c.scale.shareOfAllLast12 != null && marketLast12
            ? `전체 건기식 신고 ${fmt(marketLast12)}건 중 ${(c.scale.shareOfAllLast12 * 100).toFixed(2)}%`
            : `이 방향 제품 ${fmt(c.size.n)}개`
        )}
        {metric(
          "검색 규모",
          d?.scaleVsAnchor != null ? `비타민의 ${d.scaleVsAnchor < 0.1 ? "0.1% 미만" : `${d.scaleVsAnchor < 10 ? d.scaleVsAnchor.toFixed(1) : Math.round(d.scaleVsAnchor)}%`}` : "관측 부족",
          d ? `'${d.keywords[0]}' 최근 3개월 검색량` : "콘셉트 검색어를 찾지 못했어요"
        )}
        {metric(
          "성장성",
          `신고 ${sp == null ? (c.supply.last12 ? "신규" : "–") : `${sp > 0 ? "+" : ""}${sp}%`}`,
          `검색 ${d?.pct == null ? "관측 부족" : `${d.pct > 0 ? "+" : ""}${d.pct}%`} · 최근 3개월 기준`
        )}
        {metric(
          "경쟁 강도",
          `제조사 ${c.scale.makersLast12}곳`,
          c.scale.topMakerShare != null
            ? `상위 3곳이 최근 신고의 ${Math.round(c.scale.topMakerShare * 100)}%${c.scale.topMakers[0] ? ` (${c.scale.topMakers[0].name} ${c.scale.topMakers[0].n}건)` : ""}`
            : "최근 12개월 신고 없음"
        )}
      </div>

      {m ? (
        <div className="mt-3 rounded-lg border border-[#e6d3a5] bg-[#fdf8ec] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <VerdictBadge v={m.verdict} />
            <span className="text-[13px] font-bold text-[#7a5310]">
              AI 시장성 평가 <AiTag />
            </span>
          </div>
          <p className="mt-2 text-[15px] font-semibold leading-relaxed">{m.reason}</p>
          <dl className="mt-3 grid gap-x-6 gap-y-2.5 text-[14px] leading-relaxed sm:grid-cols-2">
            {[
              ["시장 규모", m.size],
              ["성장성", m.growth],
              ["경쟁·진입 난이도", m.competition],
              ["가장 큰 위험", m.risk],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[12.5px] font-bold text-muted">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 border-t border-[#e6d3a5] pt-2.5 text-[13.5px]">
            <b>판단을 굳히려면</b> {m.check}
          </p>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2 rounded-lg border border-dashed border-[#d9b46a] bg-[#fdf8ec] p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13.5px]">
            위 지표로 이 방향이 시장에서 통할지, 규모·성장성·경쟁을 AI가 해석해 드려요.
            {narrState === "error" && <span className="font-semibold text-[#a33a1d]"> 방금은 받지 못했어요.</span>}
          </p>
          <button type="button" onClick={onLoad} disabled={narrState === "loading"} className={`${btnPrimary} shrink-0`}>
            {narrState === "loading" ? "AI가 정리하는 중…" : "AI 분석 결과 확인하기"}
          </button>
        </div>
      )}
    </div>
  );
}

/* ───────── AI 분석 결과 버튼 ───────── */

function AiPanel({ state, onLoad }: { state: "idle" | "loading" | "done" | "error"; onLoad: () => void }) {
  if (state === "done") {
    return (
      <p className="mt-3 text-[13px] text-muted">
        <AiTag /> 표시가 있는 칸은 AI가 사실을 바탕으로 쓴 제안이고, 나머지는 데이터에서 계산한 값이에요.
      </p>
    );
  }
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-xl border border-dashed border-[#d9b46a] bg-[#fdf8ec] p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="text-[14px] leading-relaxed">
        <b>AI 분석에서 방향마다 이런 걸 정리해 드려요</b>
        <ul className="mt-1 grid gap-x-6 gap-y-0.5 text-[13px] text-muted sm:grid-cols-2">
          <li>시장에서 통할지 (시장성 판단과 이유)</li>
          <li>시장 규모와 성장성 해석</li>
          <li>경쟁 강도와 진입 난이도, 가장 큰 위험</li>
          <li>주요 고객과 구매 이유, 차별화 지점</li>
          <li>어느 방향에 먼저 투자할지와 그 이유</li>
          <li>판단을 굳히려면 다음에 확인할 것</li>
        </ul>
        {state === "error" && <p className="mt-1 text-[13px] font-semibold text-[#a33a1d]">방금은 받지 못했어요. 다시 눌러 주세요.</p>}
        {state === "loading" && <p className="mt-1 text-[13px] text-muted">방향마다 나눠 정리하고 있어요. 20~40초쯤 걸려요.</p>}
      </div>
      <button type="button" onClick={onLoad} disabled={state === "loading"} className={`${btnPrimary} shrink-0`}>
        {state === "loading" ? "AI가 정리하는 중…" : "AI 분석 결과 확인하기"}
      </button>
    </div>
  );
}

/* ───────── 선택한 콘셉트 ───────── */

function ConceptDetail({
  c,
  n,
  idea,
  narrState,
  onLoad,
  marketLast12,
}: {
  c: Concept;
  n?: ConceptNarrative;
  idea: string;
  narrState: "idle" | "loading" | "done" | "error";
  onLoad: () => void;
  marketLast12: number | null;
}) {
  const [showAll, setShowAll] = useState(false);
  const comp = c.competitor;
  const confirmed = comp.retail.length > 0;
  const list = showAll ? c.products : c.products.slice(0, 8);
  return (
    <section id="concept-detail" aria-labelledby="cd-h" className="mt-10 scroll-mt-20 rounded-xl border-[3px] border-ink bg-white p-4 sm:p-6">
      <p className="text-sm text-muted">선택한 방향</p>
      <h3 id="cd-h" className="text-[1.375rem] font-extrabold tracking-[-0.01em]">
        {c.label}
      </h3>

      <MarketBlock c={c} n={n} narrState={narrState} onLoad={onLoad} marketLast12={marketLast12} />

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <div>
          <h4 className="text-[15px] font-bold">분류 근거</h4>
          <ul className="mt-2 space-y-1.5 text-[14.5px] leading-relaxed">
            {c.basis.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
          <dl className="num mt-3 grid grid-cols-[6.5rem_1fr] gap-y-1.5 text-[14px]">
            <dt className="text-muted">함께 쓴 원료</dt>
            <dd>{c.companions.length ? c.companions.map((x) => `${x.name} ${ratio(x.used)}`).join(", ") : "없음 (단일 원료)"}</dd>
            <dt className="text-muted">제형</dt>
            <dd>{c.forms.map((x) => `${x.name} ${ratio(x.used)}`).join(", ")}</dd>
            <dt className="text-muted">표시 기능성</dt>
            <dd>{c.functionTags.map((x) => `${x.name} ${ratio(x.used)}`).join(", ")}</dd>
            <dt className="text-muted">단일 원료 제품</dt>
            <dd>{ratio(c.singleShare)}</dd>
          </dl>
        </div>
        <div>
          <h4 className="text-[15px] font-bold">월별 신고 (최근 24개월)</h4>
          <div className="mt-3">
            <Sparkline values={c.supply.series.map((p) => p.v)} width={300} height={56} label={`${c.label} 월별 신고 건수`} />
            <p className="num mt-1 flex justify-between text-[12px] text-muted">
              <span>{ym(c.supply.series[0]?.m ?? null)}</span>
              <span>{ym(c.supply.series[c.supply.series.length - 1]?.m ?? null)}</span>
            </p>
          </div>
          <p className="num mt-2 text-[14px]">
            최근 12개월 {c.supply.last12}건 · 그 전 12개월 {c.supply.prev12}건 → <b>{c.supply.trend}</b>
          </p>
          {c.demand && (
            <div className="mt-4">
              <h4 className="text-[15px] font-bold">
                {c.demand.kind === "concept" ? "콘셉트 검색 추이" : "원료 일반 검색 추이 (고객군 수요 아님)"}
              </h4>
              <p className="mt-0.5 text-[13px] text-muted">검색어: {c.demand.keywords.join(", ")} · 네이버 상대 검색량</p>
              <div className="mt-2">
                <Sparkline values={c.demand.series.map((p) => p.v)} width={300} height={48} label="월별 검색 추이" />
              </div>
              <p className="num mt-1 text-[14px]">
                {c.demand.pct == null ? "검색량이 적어 추세를 판단하기 어려워요" : `최근 3개월이 그 전 12개월보다 ${c.demand.pct > 0 ? "+" : ""}${c.demand.pct}%`}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 직접 경쟁 */}
      <div className="mt-8 rounded-lg border border-rule p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-[16px] font-extrabold">{confirmed ? "가장 직접적으로 경쟁할 상품" : "비교할 신고 품목"}</h4>
          {!confirmed && <span className="text-[13px] font-bold text-[#7a3d22]">시판 상품 미확인 · 구매 반응 미확인</span>}
        </div>
        <p className="mt-2 text-[17px] font-bold">{comp.product.name}</p>
        <p className="num text-[13.5px] text-muted">
          제조 {comp.product.manufacturer ?? "미상"} · 신고 {ym(comp.product.registeredAt)} · 제형 {comp.product.shape ?? "미상"} · 신고번호{" "}
          {comp.product.reportNumber}
        </p>
        <p className="mt-1 text-[13.5px]">원료: {comp.product.ingredients.join(", ")}</p>

        {confirmed ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-[13.5px]">
              <thead>
                <tr className="border-b border-rule text-left text-muted">
                  {["판매 브랜드", "판매 상품명", "판매처", "확인일", "판매가", "구성 일수", "1일 비용", "섭취 형태", "1일 섭취", "전면 메시지"].map((h) => (
                    <th key={h} className="px-2 py-1.5 font-bold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comp.retail.map((r, i) => (
                  <tr key={i} className="num border-b border-rule last:border-b-0">
                    <td className="px-2 py-1.5">{r.brand ?? "–"}</td>
                    <td className="px-2 py-1.5">{r.url ? <a className="text-pill underline" href={r.url} target="_blank" rel="noreferrer">{r.product_name}</a> : r.product_name}</td>
                    <td className="px-2 py-1.5">{r.seller ?? "–"}</td>
                    <td className="px-2 py-1.5">{r.checked_on}</td>
                    <td className="px-2 py-1.5">{r.price_krw != null ? `${fmt(r.price_krw)}원` : "–"}</td>
                    <td className="px-2 py-1.5">{r.pack_days ?? "–"}</td>
                    <td className="px-2 py-1.5">{r.daily_cost_krw != null ? `${fmt(Math.round(r.daily_cost_krw))}원` : "–"}</td>
                    <td className="px-2 py-1.5">{r.form ?? "–"}</td>
                    <td className="px-2 py-1.5">{r.servings_per_day ?? "–"}</td>
                    <td className="px-2 py-1.5">{r.headline ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 max-w-prose text-[13.5px] text-muted">
            이 신고 품목과 연결된 시판 상품(판매 브랜드·판매처·판매가·구성 일수)을 아직 확인하지 못했어요. 그래서 1일 비용 비교와 구매 반응은 비워 두었어요.
          </p>
        )}

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div>
            <p className="text-[13px] font-bold text-muted">같은 고객이 비교하는 이유</p>
            <ul className="mt-1 space-y-1 text-[14px]">
              {comp.sameCustomerWhy.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[13px] font-bold text-muted">이 품목의 강점</p>
            <ul className="mt-1 space-y-1 text-[14px]">
              {comp.strengths.length ? comp.strengths.map((x) => <li key={x}>{x}</li>) : <li className="text-muted">신고 정보에서 두드러진 강점은 없어요.</li>}
            </ul>
          </div>
          <div>
            <p className="text-[13px] font-bold text-muted">
              우리가 바꿀 사양 <AiTag />
            </p>
            <p className="mt-1 text-[14px]">{n?.changeSpec || "위쪽 'AI 분석 결과 확인하기'를 누르면 채워져요. 그 전에는 아래 사양 검토를 참고하세요."}</p>
          </div>
        </div>
      </div>

      {/* 제품 사양 검토 */}
      <div className="mt-8">
        <h4 className="text-[16px] font-extrabold">제품 사양 검토</h4>
        <p className="mt-0.5 text-[13px] text-muted">
          이 방향의 제품 {fmt(c.size.n)}개 기준. 표시량은 기준규격에 적힌 값 중 가장 흔한 값이고, 지표성분으로 적힌 경우 성분명을 함께 적었어요.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-[14px]">
            <thead>
              <tr className="border-b border-ink text-left text-[12.5px] text-muted">
                <th className="py-2 pr-3 font-bold">원료</th>
                <th className="py-2 pr-3 font-bold">사용 제품</th>
                <th className="py-2 pr-3 font-bold">흔한 표시량</th>
                <th className="py-2 pr-3 font-bold">식약처 1일 기준</th>
                <th className="py-2 font-bold">기준 안 위치</th>
              </tr>
            </thead>
            <tbody>
              {c.spec.map((s) => (
                <tr key={s.name} className="num border-b border-rule">
                  <td className="py-2 pr-3 font-semibold">{s.name}</td>
                  <td className="py-2 pr-3">
                    {ratio(s.used)} <span className="text-muted">({pctOf(s.used)}%)</span>
                  </td>
                  <td className="py-2 pr-3">
                    {s.dosage ?? <span className="text-muted">확인 안 됨</span>}
                    {s.dosage && <span className="ml-1 text-[12px] text-muted">({s.dosageN}개 확인)</span>}
                  </td>
                  <td className="py-2 pr-3">{s.standard ?? <span className="text-muted">개별인정·기준 없음</span>}</td>
                  <td className="py-2">{s.position ?? <span className="text-muted">–</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {c.recognitions.length > 0 && (
          <div className="mt-4">
            <p className="text-[13px] font-bold text-muted">이 방향에서 쓰인 개별인정 원료</p>
            <ul className="mt-1 space-y-1 text-[14px]">
              {c.recognitions.map((r) => (
                <li key={r.no} className="num">
                  제{r.no}호 {r.material ?? ""} <span className="text-muted">({r.company ?? "인정 업체 미상"})</span> — {r.used}개 제품
                </li>
              ))}
            </ul>
          </div>
        )}
        {c.differentiation.length > 0 && (
          <div className="mt-4">
            <p className="text-[13px] font-bold text-muted">데이터에서 보이는 차별화 후보</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-[14px]">
              {c.differentiation.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 포함 제품 */}
      <div className="mt-8">
        <h4 className="text-[16px] font-extrabold">이 방향에 묶인 제품</h4>
        <p className="num mt-0.5 text-[13px] text-muted">
          {fmt(c.size.n)}개 중 최근 신고 {Math.min(c.products.length, showAll ? c.products.length : 8)}개
        </p>
        <ul className="mt-2 divide-y divide-rule border-y border-rule">
          {list.map((p) => (
            <ProductRow key={p.id} p={p} />
          ))}
        </ul>
        {c.products.length > 8 && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className={`${btnGhost} mt-3`}>
            {showAll ? "접기" : `${c.products.length}개까지 더 보기`}
          </button>
        )}
      </div>
      <p className="sr-only">분석 아이디어: {idea}</p>
    </section>
  );
}

function ProductRow({ p }: { p: ProductCard }) {
  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold">{p.name}</span>
        {p.status
          .filter((s) => s !== "판매 미확인")
          .map((s) => (
            <span key={s} className="rounded bg-[#f3ece8] px-1.5 text-[11.5px] font-bold text-[#7a3d22]">
              {s}
            </span>
          ))}
      </div>
      <p className="num text-[13px] text-muted">
        {p.manufacturer} · {ym(p.registeredAt)} · {p.shape ?? "제형 미상"} · {p.ingredients.slice(0, 5).join(", ")}
        {p.ingredients.length > 5 ? ` 외 ${p.ingredients.length - 5}종` : ""}
      </p>
    </li>
  );
}

/* ───────── 투자 판단 ───────── */

function DecisionSection({
  data,
  ordered,
  narr,
  narrState,
  onLoad,
}: {
  data: Analysis;
  ordered: Concept[];
  narr: Narrative | null;
  narrState: string;
  onLoad: () => void;
}) {
  const [first, second] = data.decisions;
  const byId = new Map(ordered.map((c) => [c.id, c]));
  const card = (d: Decision, title: string) => {
    const c = byId.get(d.conceptId)!;
    return (
      <div className="rounded-lg border border-rule bg-white p-4">
        <p className="text-[13px] font-bold text-muted">{title}</p>
        <p className="mt-0.5 text-[17px] font-extrabold">{c.label}</p>
        <div className="mt-2">
          <NextBadge next={d.next} />
        </div>
        <dl className="num mt-3 grid grid-cols-[8.5rem_1fr] gap-y-1 text-[13.5px]">
          <dt className="text-muted">신고(공급)</dt>
          <dd>{d.axes.supply}</dd>
          <dt className="text-muted">소비자 관심</dt>
          <dd>{d.axes.demand}</dd>
          <dt className="text-muted">구매 성과</dt>
          <dd>{d.axes.purchase}</dd>
        </dl>
        <ul className="mt-3 space-y-1 text-[13.5px] text-muted">
          {d.facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </div>
    );
  };
  return (
    <section aria-labelledby="dec-h" className="mt-14">
      <SectionHead
        id="dec-h"
        title="어느 방향에 어디까지 투자할지"
        note="신고가 많은 방향, 소비자 관심이 늘어난 방향, 구매 성과가 확인된 방향을 따로 봤어요. 판매 자료가 없어 성공 확률이나 과거 추천의 적중률은 계산하지 않고, 지금 할 다음 결정을 제시해요."
      />
      <div className={`mt-4 grid gap-4 ${second ? "md:grid-cols-2" : ""}`}>
        {card(first, "우선 볼 방향")}
        {second && card(second, "차순위")}
      </div>
      <div className="mt-5 rounded-lg bg-[#fbf6ea] p-4 sm:p-5">
        <p className="text-[13px] font-bold text-[#7a5310]">
          판단 이유 <AiTag />
        </p>
        {narr?.decision ? (
          <dl className="mt-2 space-y-3 text-[15px] leading-relaxed">
            <div>
              <dt className="font-bold">지금 이 방향을 먼저 볼 이유</dt>
              <dd>{narr.decision.whyNow}</dd>
            </div>
            <div>
              <dt className="font-bold">가장 강한 반대 근거</dt>
              <dd>{narr.decision.counter}</dd>
            </div>
            <div>
              <dt className="font-bold">추천을 바꿀 조건</dt>
              <dd>{narr.decision.changeIf}</dd>
            </div>
          </dl>
        ) : (
          <p className="mt-2 text-[14px] text-muted">
            {narrState === "loading" ? (
              "AI가 판단 이유를 쓰는 중이에요…"
            ) : narrState === "error" ? (
              "AI 판단 이유를 받지 못했어요. 위 사실 항목으로 판단해 주세요."
            ) : (
              <button type="button" onClick={onLoad} className={btnPrimary}>
                AI 분석 결과 확인하기
              </button>
            )}
          </p>
        )}
      </div>
    </section>
  );
}

/* ───────── 한 장 기획안 ───────── */

function PlanSection({ data, c }: { data: Analysis; c: Concept }) {
  const [plan, setPlan] = useState<PlanSheet | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  async function make() {
    setState("loading");
    try {
      const r = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          facts: {
            idea: data.scope.idea,
            target: data.scope.target,
            user_phrase: data.scope.need.userPhrase,
            official_claims: data.officialClaims.map((x) => x.text),
            concept: conceptFacts(c),
            decision: data.decisions.find((d) => d.conceptId === c.id),
          },
        }),
      });
      if (!r.ok) throw new Error();
      setPlan((await r.json()).plan);
      setState("idle");
    } catch {
      setState("error");
    }
  }
  const rows: [string, React.ReactNode][] = plan
    ? [
        ["타깃", plan.target],
        ["한 문장 콘셉트", plan.concept],
        ["직접 경쟁 상품", plan.competitor],
        ["고객이 바꿀 이유", plan.switchReason],
        [
          "개발할 사양",
          <ul key="s" className="list-disc space-y-0.5 pl-5">
            {plan.specs.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>,
        ],
        ["목표 가격대의 근거", plan.priceBasis],
        ["첫 검증 과제", plan.firstTest],
      ]
    : [];
  return (
    <section aria-labelledby="plan-h" className="mt-14">
      <SectionHead id="plan-h" title="한 장 기획안" note={`선택한 방향 '${c.label}'의 사실로 기획안 초안을 만들어요.`} />
      {!plan ? (
        <div className="mt-4">
          <button type="button" onClick={make} disabled={state === "loading"} className={btnPrimary}>
            {state === "loading" ? "AI가 기획안을 쓰는 중…" : "AI 기획안 확인하기"}
          </button>
          {state === "error" && <p className="mt-2 text-sm text-[#a33a1d]">기획안을 만들지 못했어요. 다시 눌러 주세요.</p>}
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-rule bg-white p-4 sm:p-6">
          <p className="text-[13px] font-bold text-[#7a5310]">
            기획안 초안 <AiTag />
          </p>
          <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-[9rem_1fr]">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-[13px] font-bold text-muted">{k}</dt>
                <dd className="text-[15px] leading-relaxed">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}

/* ───────── 시장 대비 특징 ───────── */

function CharacteristicSection({ data }: { data: Analysis }) {
  const times = (x: number) => (x >= 100 ? "100배 이상" : `${x.toFixed(1)}배`);
  return (
    <section aria-labelledby="char-h" className="mt-14">
      <SectionHead
        id="char-h"
        title="이 시장에서 특히 많이 쓰는 원료와 조합"
        note="원료는 직접 경쟁군에서 쓰는 비율을 시장 전체 비율과 비교했어요. 배수가 클수록 이 고객군에 특화된 원료예요. 조합은 이 시장 안에서 두 원료가 따로 쓰일 때 기대되는 수보다 얼마나 자주 함께 쓰이는지예요."
      />
      <div className="mt-4 grid gap-8 lg:grid-cols-2">
        <table className="w-full border-collapse text-[14px]">
          <thead>
            <tr className="border-b border-ink text-left text-[12.5px] text-muted">
              <th className="py-2 pr-2 font-bold">원료</th>
              <th className="py-2 pr-2 font-bold">직접 경쟁군</th>
              <th className="py-2 pr-2 font-bold">시장 전체</th>
              <th className="py-2 font-bold">배수</th>
            </tr>
          </thead>
          <tbody>
            {data.characteristic.map((x) => (
              <tr key={x.name} className="num border-b border-rule">
                <td className="py-2 pr-2 font-semibold">{x.name}</td>
                <td className="py-2 pr-2">
                  {ratio(x.inGroup)} <span className="text-muted">({pctOf(x.inGroup)}%)</span>
                </td>
                <td className="py-2 pr-2">
                  {ratio(x.market)} <span className="text-muted">({((x.market.n / Math.max(x.market.of, 1)) * 100).toFixed(1)}%)</span>
                </td>
                <td className="py-2 font-bold">{times(x.lift)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.pairs.length > 0 && (
          <table className="w-full border-collapse text-[14px]">
            <thead>
              <tr className="border-b border-ink text-left text-[12.5px] text-muted">
                <th className="py-2 pr-2 font-bold">함께 쓰는 조합</th>
                <th className="py-2 pr-2 font-bold">직접 경쟁군</th>
                <th className="py-2 font-bold">이 시장에서 우연히 겹칠 때보다</th>
              </tr>
            </thead>
            <tbody>
              {data.pairs.map((p) => (
                <tr key={p.a + p.b} className="num border-b border-rule">
                  <td className="py-2 pr-2 font-semibold">
                    {p.a} + {p.b}
                  </td>
                  <td className="py-2 pr-2">{ratio(p.inGroup)}</td>
                  <td className="py-2 font-bold">{times(p.expectedRatio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
