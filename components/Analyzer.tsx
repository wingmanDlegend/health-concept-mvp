"use client";

import { useEffect, useRef, useState } from "react";

type AnalyzeResponse = {
  concept: string;
  keywords: string[];
  products: Array<{
    id: number;
    product_name: string | null;
    manufacturer: string | null;
    functionality: string | null;
    functional_ingredients: string[] | null;
    detail_url: string | null;
    score: number;
    matched: string[];
  }>;
  ingredients: Array<{
    ingredient: string;
    count: number;
    frequency: number;
    dosageSamples: Array<{ amount: string; per_serving?: string }>;
  }>;
  /** 0건일 때만 바로 채워져 오고, 보통은 null → /api/curate 로 따로 받는다 */
  curation: Curation | null;
  curationInput: { products: Array<{ product_name: string | null; functional_ingredients: string[] }> } | null;
  meta: { totalMatched: number; usedLLM: boolean };
};

type Curation = {
  summary: string;
  ingredientSuggestions: Array<{
    ingredient: string;
    reason: string;
    frequency?: number;
    dosageHint?: string;
  }>;
};
type CurationStatus = "idle" | "loading" | "done" | "error";

const EXAMPLES = [
  "눈 건강을 챙기고 싶은 40대 직장인용 종합 영양제",
  "수험생을 위한 집중력 & 피로개선 기능성",
  "여성 갱년기 호르몬 밸런스 지원",
  "운동 수행 능력 향상 + 근육 회복",
];

const fmt = (n: number) => n.toLocaleString("ko-KR");
const pct = (f: number) => `${Math.round(f * 100)}%`;

/** 다른 곳(메인 동향 보드 등)에서 이 이벤트를 보내면 해당 컨셉으로 바로 분석한다. */
export const ANALYZE_EVENT = "analyze-concept";

export default function Analyzer({ trending = [] }: { trending?: string[] }) {
  const [concept, setConcept] = useState("");
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [curation, setCuration] = useState<Curation | null>(null);
  const [curationStatus, setCurationStatus] = useState<CurationStatus>("idle");
  const requestIdRef = useRef(0);
  const resultRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLElement>(null);
  const loadingRef = useRef(false);

  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const started = Date.now();
    const id = setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000
    );
    return () => clearInterval(id);
  }, [loading]);

  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  useEffect(() => {
    const onAnalyze = (e: Event) => {
      const text = String((e as CustomEvent).detail ?? "").trim();
      if (!text || loadingRef.current) return;
      setConcept(text);
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      submit(text);
    };
    window.addEventListener(ANALYZE_EVENT, onAnalyze);
    return () => window.removeEventListener(ANALYZE_EVENT, onAnalyze);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(text: string) {
    const requestId = ++requestIdRef.current;
    setError(null);
    setResult(null);
    setCuration(null);
    setCurationStatus("idle");
    setLoading(true);
    loadingRef.current = true;
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ concept: text }),
      });
      if (!res.ok) {
        // 서버는 { error, code } 형태의 JSON 을 돌려준다. 원문 JSON 을 그대로 노출하지 않는다.
        let msg = `요청에 실패했습니다. (HTTP ${res.status})`;
        try {
          const body = await res.json();
          if (body?.error) msg = String(body.error);
        } catch {
          /* JSON 이 아니면 기본 메시지 사용 */
        }
        throw new Error(msg);
      }
      const data = (await res.json()) as AnalyzeResponse;
      if (requestId !== requestIdRef.current) return;
      setResult(data);
      if (data.curation) {
        setCuration(data.curation);
        setCurationStatus("done");
      } else if (data.curationInput) {
        // 결과는 이미 화면에 띄우고, AI 요약은 뒤이어 받는다.
        void loadCuration(requestId, data);
      }
    } catch (e: any) {
      setError(e?.message ?? "요청에 실패했습니다.");
    } finally {
      setLoading(false);
      loadingRef.current = false;
    }
  }

  async function loadCuration(requestId: number, data: AnalyzeResponse) {
    setCurationStatus("loading");
    try {
      const res = await fetch("/api/curate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          concept: data.concept,
          keywords: data.keywords,
          products: data.curationInput?.products ?? [],
          ingredients: data.ingredients,
          totalMatched: data.meta.totalMatched,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { curation: Curation };
      if (requestId !== requestIdRef.current) return;
      setCuration(body.curation);
      setCurationStatus("done");
    } catch {
      if (requestId !== requestIdRef.current) return;
      setCurationStatus("error");
    }
  }

  const canSubmit = !loading && concept.trim().length > 0;

  return (
    <>
      <section ref={formRef} className="scroll-mt-6 pt-10 sm:pt-14">
        <h1 className="max-w-3xl text-[2rem] font-extrabold leading-[1.2] tracking-[-0.03em] sm:text-[3.25rem]">
          어떤 건기식을 만들고 싶으세요?
        </h1>
        <p className="mt-4 max-w-prose text-[17px] leading-relaxed text-muted">
          컨셉을 한두 문장으로 적어 주세요. 이미 신고된 비슷한 제품과, 그
          제품들이 실제로 많이 쓰는 원료를 찾아 정리해 드려요.
        </p>

        <form
          className="mt-8"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) submit(concept.trim());
          }}
        >
          <label htmlFor="concept" className="sr-only">
            만들고 싶은 건기식 컨셉
          </label>
          <textarea
            id="concept"
            value={concept}
            onChange={(e) => setConcept(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && canSubmit) {
                e.preventDefault();
                submit(concept.trim());
              }
            }}
            placeholder="예: 눈 건강을 챙기고 싶은 40대 직장인용 종합 영양제"
            rows={3}
            className="block w-full resize-y rounded-md border-2 border-ink bg-white px-4 py-3.5 text-lg leading-relaxed text-ink outline-none placeholder:text-[#9aa6a0] focus:border-pill focus-visible:outline-none sm:text-xl"
          />

          <div className="mt-4 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="text-sm">
              <span className="text-muted">예시로 채우기</span>
              <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
                {EXAMPLES.map((ex) => (
                  <li key={ex}>
                    <button
                      type="button"
                      onClick={() => setConcept(ex)}
                      className="text-left text-ink underline decoration-rule decoration-1 underline-offset-4 hover:decoration-pill"
                    >
                      {ex}
                    </button>
                  </li>
                ))}
              </ul>
              {trending.length > 0 && (
                <>
                  <span className="mt-4 block text-muted">요즘 뜨는 원료로 바로 분석</span>
                  <ul className="mt-1.5 flex flex-wrap gap-2">
                    {trending.map((t) => (
                      <li key={t}>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => {
                            setConcept(t);
                            submit(t);
                          }}
                          className="rounded-full border border-pill px-3 py-1 font-semibold text-pill hover:bg-pill hover:text-white disabled:opacity-50"
                        >
                          {t}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <button
              type="submit"
              disabled={!canSubmit}
              className="num shrink-0 rounded-md bg-pill px-6 py-3 text-base font-bold text-white transition-colors hover:bg-[#174a3c] disabled:cursor-not-allowed disabled:bg-[#9db3aa]"
            >
              {loading ? `분석 중 ${elapsed}초` : "분석하기"}
            </button>
          </div>
        </form>

        <div aria-live="polite">
          {loading && (
            <p className="mt-8 text-sm text-muted">
              검색어를 뽑고 DB에서 비슷한 제품을 찾고 있어요. 결과가 먼저
              뜨고, AI 요약은 뒤이어 채워져요.
            </p>
          )}
          {error && (
            <div
              role="alert"
              className="mt-8 border-l-4 border-[#b42318] bg-white px-4 py-3 text-[15px] text-[#7a1a12]"
            >
              {error}
            </div>
          )}
        </div>
      </section>

      {result && (
        <div
          ref={resultRef}
          tabIndex={-1}
          className="mt-16 outline-none sm:mt-20"
        >
          <ResultView data={result} curation={curation} status={curationStatus} />
        </div>
      )}
    </>
  );
}

function ResultView({
  data,
  curation,
  status,
}: {
  data: AnalyzeResponse;
  curation: Curation | null;
  status: CurationStatus;
}) {
  const total = data.meta.totalMatched;
  const base = Math.min(total, 100);

  return (
    <div className="space-y-16 sm:space-y-20">
      {/* 시장 요약 */}
      <section aria-labelledby="summary-h">
        <h2
          id="summary-h"
          className="num text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em] sm:text-[2.5rem]"
        >
          {total > 0 ? `비슷한 제품 ${fmt(total)}건` : "비슷한 제품을 찾지 못했어요"}
        </h2>
        {curation ? (
          <p className="mt-4 max-w-prose text-[17px] leading-[1.8]">{curation.summary}</p>
        ) : status === "loading" ? (
          <p className="mt-4 max-w-prose text-[17px] leading-[1.8] text-muted" aria-live="polite">
            <span className="animate-pulse">AI가 시장 요약과 추천 조합을 쓰고 있어요…</span>
          </p>
        ) : status === "error" ? (
          <p className="mt-4 max-w-prose text-[15px] leading-relaxed text-muted">
            AI 요약을 만들지 못했어요. 아래 원료 구성표와 제품 목록은 DB 데이터라 그대로 볼 수 있어요.
          </p>
        ) : null}
        {data.keywords.length > 0 && (
          <p className="mt-5 max-w-prose text-sm leading-relaxed text-muted">
            검색에 쓴 말: {data.keywords.join(", ")}
          </p>
        )}
      </section>

      {total > 0 && (
        <IngredientLabel data={data} base={base} curation={curation} status={status} />
      )}

      {data.products.length > 0 && <ProductList data={data} />}
    </div>
  );
}

/**
 * 건기식 포장의 '영양·기능정보' 표를 닮은 원료 구성표.
 * 위: DB 집계 (실제 사용 빈도), 아래: 추천 조합 (AI 큐레이션).
 */
function IngredientLabel({
  data,
  base,
  curation,
  status,
}: {
  data: AnalyzeResponse;
  base: number;
  curation: Curation | null;
  status: CurationStatus;
}) {
  const rows = data.ingredients.slice(0, 10);
  const maxF = Math.max(...rows.map((r) => r.frequency), 0.01);
  const suggestions = curation?.ingredientSuggestions ?? [];

  return (
    <section
      aria-labelledby="label-h"
      className="border-[3px] border-ink bg-white"
    >
      <div className="px-5 pb-3 pt-4 sm:px-7 sm:pt-5">
        <h2
          id="label-h"
          className="text-2xl font-extrabold tracking-[-0.02em] sm:text-[1.75rem]"
        >
          원료 구성표
        </h2>
        <p className="num mt-1 text-sm text-muted">
          비슷한 제품 상위 {fmt(base)}개가 실제로 넣은 기능성 원료
        </p>
      </div>

      <div className="border-t-[6px] border-ink" />

      {rows.length > 0 ? (
        <table className="num w-full border-collapse text-[15px]">
          <thead>
            <tr className="border-b-2 border-ink text-left text-xs font-bold">
              <th scope="col" className="py-2 pl-5 pr-2 sm:pl-7">
                원료
              </th>
              <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell">
                사용 제품
              </th>
              <th scope="col" className="w-[38%] px-2 py-2 sm:w-[30%]">
                비율
              </th>
              <th scope="col" className="hidden py-2 pl-2 pr-7 md:table-cell">
                함량 예
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.ingredient} className="border-b border-rule last:border-b-0">
                <th
                  scope="row"
                  className="py-2.5 pl-5 pr-2 text-left font-semibold sm:pl-7"
                >
                  {r.ingredient}
                  <span className="mt-0.5 block text-xs font-normal text-muted md:hidden">
                    {fmt(r.count)}개 제품
                    {r.dosageSamples[0] ? `, 함량 예 ${r.dosageSamples[0].amount}` : ""}
                  </span>
                </th>
                <td className="hidden px-2 py-2.5 text-right sm:table-cell">
                  {fmt(r.count)}개
                </td>
                <td className="px-2 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="h-2.5 flex-1 bg-[#e3e9e5]">
                      <div
                        className="h-full bg-pill"
                        style={{ width: `${(r.frequency / maxF) * 100}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-bold">{pct(r.frequency)}</span>
                  </div>
                </td>
                <td className="hidden py-2.5 pl-2 pr-7 text-muted md:table-cell">
                  {r.dosageSamples[0]?.amount ?? "–"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="px-5 py-4 text-sm text-muted sm:px-7">
          집계할 원료 정보가 없어요.
        </p>
      )}

      {status === "loading" && (
        <>
          <div className="border-t-[6px] border-ink" />
          <div className="px-5 pb-6 pt-4 sm:px-7">
            <h3 className="text-lg font-extrabold">추천 조합</h3>
            <p className="mt-1 animate-pulse text-sm text-muted">
              AI 요약과 함께 곧 채워져요.
            </p>
          </div>
        </>
      )}

      {suggestions.length > 0 && (
        <>
          <div className="border-t-[6px] border-ink" />
          <div className="px-5 pb-6 pt-4 sm:px-7">
            <h3 className="text-lg font-extrabold">추천 조합</h3>
            <p className="mt-1 max-w-prose text-sm text-muted">
              위 데이터를 바탕으로 AI가 고른 주력 원료와, 데이터 밖에서 고른 차별화
              원료예요. 차별화 원료는 근거 데이터가 없으니 따로 검토가 필요해요.
            </p>
            <ul className="mt-4 divide-y divide-rule border-y border-rule">
              {suggestions.map((s) => {
                const backed = typeof s.frequency === "number" && s.frequency > 0;
                return (
                  <li
                    key={s.ingredient}
                    className="grid gap-1 py-3 sm:grid-cols-[minmax(0,14rem)_1fr_auto] sm:items-baseline sm:gap-4"
                  >
                    <span className="font-bold">{s.ingredient}</span>
                    <span className="text-[15px] leading-relaxed text-ink/80">
                      {s.reason}
                      {s.dosageHint && (
                        <span className="text-muted"> 함량 예 {s.dosageHint}</span>
                      )}
                    </span>
                    {backed ? (
                      <span className="num justify-self-start text-sm font-bold text-pill sm:justify-self-end">
                        제품 {pct(s.frequency!)}가 사용
                      </span>
                    ) : (
                      <span className="justify-self-start rounded-full bg-capsule/25 px-2.5 py-0.5 text-sm font-bold text-[#7a5208] sm:justify-self-end">
                        차별화 제안
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}

function ProductList({ data }: { data: AnalyzeResponse }) {
  return (
    <section aria-labelledby="products-h">
      <h2
        id="products-h"
        className="text-2xl font-extrabold tracking-[-0.02em] sm:text-[1.75rem]"
      >
        가장 가까운 제품 {data.products.length}개
      </h2>
      <p className="mt-1 text-sm text-muted">
        검색어가 많이 겹치는 순서예요. 밑줄 친 말이 이 제품과 겹친 검색어예요.
      </p>

      <ol className="mt-6 border-t-2 border-ink">
        {data.products.map((p) => {
          const ings = p.functional_ingredients ?? [];
          return (
            <li key={p.id} className="border-b border-rule py-5">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <h3 className="text-[17px] font-bold leading-snug">
                  {p.product_name ?? "(제품명 없음)"}
                </h3>
                <span className="shrink-0 text-sm text-muted">
                  {p.manufacturer ?? "제조사 정보 없음"}
                </span>
              </div>
              {p.functionality && (
                <p className="mt-2 text-[15px] leading-relaxed">
                  <span className="text-muted">기능성 </span>
                  {p.functionality}
                </p>
              )}
              {ings.length > 0 && (
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  원료 {ings.slice(0, 8).join(", ")}
                  {ings.length > 8 ? ` 외 ${ings.length - 8}개` : ""}
                </p>
              )}
              {p.matched.length > 0 && (
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                  {p.matched.map((m) => (
                    <span
                      key={m}
                      className="font-semibold text-pill underline decoration-2 underline-offset-4"
                    >
                      {m}
                    </span>
                  ))}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
