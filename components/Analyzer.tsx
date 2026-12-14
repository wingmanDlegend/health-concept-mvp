"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Signal } from "@/lib/market";
import Sparkline from "./Sparkline";
import SignalPill, { Delta } from "./SignalPill";

type Product = {
  id: number;
  product_name: string | null;
  manufacturer: string | null;
  registered_at: string | null;
  functionality: string | null;
  functional_ingredients: string[] | null;
  score: number;
  matched: string[];
  api_listed?: boolean | null;
};

type RecognitionRow = {
  recognition_no: string;
  recognized_on: string | null;
  company: string;
  material: string;
  function_text: string | null;
  daily_intake: string | null;
  products: number;
  products_12m: number;
  makers: number;
  used_here: number;
};

type AnalyzeResponse = {
  concept: string;
  keywords: string[];
  products: Product[];
  ingredients: Array<{
    ingredient: string;
    count: number;
    frequency: number;
    dosageSamples: Array<{ amount: string; per_serving?: string }>;
    standard?: string | null; // 식약처 고시 1일 섭취 기준
  }>;
  signals?: Signal[];
  recognitions?: RecognitionRow[];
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

const MAX_LEN = 200;
const EXAMPLES = [
  "눈 건강을 챙기고 싶은 40대 직장인용 종합 영양제",
  "수험생을 위한 집중력 & 피로개선 기능성",
  "여성 갱년기 호르몬 밸런스 지원",
  "운동 수행 능력 향상 + 근육 회복",
];

const fmt = (n: number) => n.toLocaleString("ko-KR");
const pct = (f: number) => `${Math.round(f * 100)}%`;
const shortDate = (d: string | null) => (d ? d.slice(2).replace(/-/g, ".") : "");

/** 다른 곳(시장 동향 등)에서 이 이벤트를 보내면 해당 컨셉으로 바로 분석한다. */
export const ANALYZE_EVENT = "analyze-concept";

export default function Analyzer({
  trending = [],
  initialQuery = "",
}: {
  trending?: string[];
  initialQuery?: string;
}) {
  const [concept, setConcept] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<{ message: string; query: string } | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [curation, setCuration] = useState<Curation | null>(null);
  const [curationStatus, setCurationStatus] = useState<CurationStatus>("idle");
  const [toast, setToast] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const loadingRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const started = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [loading]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(id);
  }, [toast]);

  const scrollToOutput = () =>
    requestAnimationFrame(() =>
      outputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    );

  const submit = useCallback(async (raw: string) => {
    const text = raw.trim().slice(0, MAX_LEN);
    if (!text || loadingRef.current) return;
    const requestId = ++requestIdRef.current;
    setConcept(text);
    setError(null);
    setResult(null);
    setCuration(null);
    setCurationStatus("idle");
    setLoading(true);
    loadingRef.current = true;
    // 분석 내용을 주소에 남겨, 새로고침·공유해도 같은 분석을 다시 볼 수 있게 한다.
    window.history.replaceState(null, "", `?q=${encodeURIComponent(text)}`);
    scrollToOutput();
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ concept: text }),
      });
      if (!res.ok) {
        let msg = "분석하지 못했어요. 잠시 후 다시 시도해 주세요.";
        try {
          const body = await res.json();
          if (body?.error) msg = String(body.error);
        } catch {
          /* 기본 메시지 사용 */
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
        void loadCuration(requestId, data);
      }
    } catch (e: any) {
      if (requestId !== requestIdRef.current) return;
      setError({ message: e?.message ?? "분석하지 못했어요.", query: text });
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        loadingRef.current = false;
      }
    }
  }, []);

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

  // 공유 링크(?q=)로 들어오면 바로 분석
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (initialQuery.trim()) submit(initialQuery);
  }, [initialQuery, submit]);

  // 시장 동향의 원료·기능성 버튼
  useEffect(() => {
    const onAnalyze = (e: Event) => submit(String((e as CustomEvent).detail ?? ""));
    window.addEventListener(ANALYZE_EVENT, onAnalyze);
    return () => window.removeEventListener(ANALYZE_EVENT, onAnalyze);
  }, [submit]);

  function reset() {
    requestIdRef.current++;
    loadingRef.current = false;
    setLoading(false);
    setResult(null);
    setError(null);
    setCuration(null);
    setCurationStatus("idle");
    setConcept("");
    window.history.replaceState(null, "", window.location.pathname);
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => inputRef.current?.focus(), 300);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setToast("분석 링크를 복사했어요");
    } catch {
      setToast("링크를 복사하지 못했어요. 주소창의 주소를 복사해 주세요");
    }
  }

  const len = concept.length;
  const canSubmit = !loading && concept.trim().length > 0;

  return (
    <>
      <section id="analyze" aria-labelledby="hero-h" className="scroll-mt-20 pt-10 sm:pt-16">
        <h1
          id="hero-h"
          className="max-w-3xl text-[1.875rem] font-extrabold leading-[1.22] tracking-[-0.03em] sm:text-[2.875rem]"
        >
          어떤 건강기능식품을 기획하고 계세요?
        </h1>
        <p className="mt-3 max-w-prose text-[16px] leading-relaxed text-muted sm:text-[17px]">
          컨셉을 적으면 식약처에 신고된 비슷한 제품과, 그 제품들이 실제로 쓰는 원료·함량을
          정리해 드려요.
        </p>

        <form
          className="mt-7 rounded-xl border border-rule bg-white p-4 sm:p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) submit(concept);
          }}
        >
          <label htmlFor="concept" className="block text-[15px] font-bold">
            제품 컨셉
          </label>
          <p id="concept-help" className="mt-0.5 text-sm text-muted">
            타깃, 기대하는 기능, 관심 있는 원료를 함께 적으면 결과가 더 정확해져요.
          </p>
          <textarea
            ref={inputRef}
            id="concept"
            aria-describedby="concept-help"
            value={concept}
            maxLength={MAX_LEN}
            onChange={(e) => setConcept(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && canSubmit) {
                e.preventDefault();
                submit(concept);
              }
            }}
            placeholder="예: 눈 건강을 챙기고 싶은 40대 직장인용 종합 영양제"
            rows={3}
            className="mt-3 block w-full resize-y rounded-lg border border-[#b9c4be] bg-paper/40 px-3.5 py-3 text-[17px] leading-relaxed text-ink outline-none transition-colors placeholder:text-[#8f9b95] focus:border-pill focus:bg-white focus-visible:outline-none sm:text-lg"
          />
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="num text-xs text-muted">
              <span className={len >= MAX_LEN ? "font-bold text-[#a33a1d]" : ""}>{len}</span>/{MAX_LEN}
              <span className="ml-3 hidden sm:inline">Ctrl·⌘ + Enter로 바로 분석</span>
            </p>
            <button
              type="submit"
              disabled={!canSubmit}
              className="num inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg bg-pill px-5 text-[15px] font-bold text-white transition-colors hover:bg-[#174a3c] disabled:cursor-not-allowed disabled:border disabled:border-rule disabled:bg-transparent disabled:text-[#8f9b95]"
            >
              {loading ? (
                <>
                  <Spinner /> 분석 중 {elapsed}초
                </>
              ) : (
                <>
                  분석하기 <ArrowIcon />
                </>
              )}
            </button>
          </div>
        </form>

        <div className="mt-5 space-y-4">
          <ChipRow label="예시 컨셉으로 채우기">
            {EXAMPLES.map((ex) => (
              <Chip key={ex} onClick={() => { setConcept(ex); inputRef.current?.focus(); }}>
                {ex}
              </Chip>
            ))}
          </ChipRow>
          {trending.length > 0 && (
            <ChipRow label="신고가 늘어난 원료로 바로 분석">
              {trending.map((t) => (
                <Chip key={t} tone="accent" disabled={loading} onClick={() => submit(t)}>
                  {t}
                </Chip>
              ))}
            </ChipRow>
          )}
        </div>
      </section>

      <div ref={outputRef} className="scroll-mt-20" aria-live="polite">
        {loading && <ResultSkeleton concept={concept} elapsed={elapsed} />}

        {error && !loading && (
          <div role="alert" className="mt-12 rounded-xl border border-[#e8b4a6] bg-[#fdf3ef] p-5">
            <p className="font-bold text-[#7a2e16]">분석하지 못했어요</p>
            <p className="mt-1 text-[15px] text-[#7a2e16]">{error.message}</p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => submit(error.query)} className={btnPrimary}>
                다시 시도
              </button>
              <button type="button" onClick={reset} className={btnGhost}>
                새로 분석
              </button>
            </div>
          </div>
        )}

        {result && !loading && (
          <ResultView
            data={result}
            curation={curation}
            status={curationStatus}
            onCopy={copyLink}
            onReset={reset}
          />
        )}
      </div>

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-2.5 text-sm font-semibold text-white"
        >
          {toast}
        </div>
      )}
    </>
  );
}

/* ───────────── 작은 부품 ───────────── */

const btnPrimary =
  "inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-pill px-4 text-sm font-bold text-white transition-colors hover:bg-[#174a3c]";
const btnGhost =
  "inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rule bg-white px-4 text-sm font-bold text-ink transition-colors hover:border-ink";

function ChipRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[13px] font-semibold text-muted">{label}</p>
      <div className="mt-2 flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Chip({
  children,
  onClick,
  tone = "neutral",
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  tone?: "neutral" | "accent";
  disabled?: boolean;
}) {
  const cls =
    tone === "accent"
      ? "border-pill/40 bg-[#e4efe9] text-pill hover:border-pill"
      : "border-rule bg-white text-ink hover:border-ink";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`min-h-[38px] rounded-full border px-3.5 text-left text-sm font-semibold transition-colors disabled:opacity-50 ${cls}`}
    >
      {children}
    </button>
  );
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".3" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-[#e1e7e3] ${className}`} />;
}

function ResultSkeleton({ concept, elapsed }: { concept: string; elapsed: number }) {
  return (
    <div className="mt-12" aria-busy="true">
      <p className="text-sm text-muted">
        &ldquo;{concept}&rdquo; 분석 중 · {elapsed}초
      </p>
      <p className="mt-1 text-sm text-muted">
        키워드를 정리하고 비슷한 제품을 찾고 있어요. 보통 3초 안팎이면 결과가 먼저 나오고,
        AI 요약은 이어서 채워져요.
      </p>
      <Bar className="mt-6 h-9 w-64" />
      <Bar className="mt-4 h-4 w-full max-w-prose" />
      <Bar className="mt-2 h-4 w-5/6 max-w-prose" />
      <div className="mt-10 rounded-xl border-[3px] border-[#d4dcd7] bg-white p-5">
        <Bar className="h-6 w-32" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="mt-4 flex items-center gap-4">
            <Bar className="h-4 w-32" />
            <Bar className="h-2.5 flex-1" />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────────── 결과 ───────────── */

function ResultView({
  data,
  curation,
  status,
  onCopy,
  onReset,
}: {
  data: AnalyzeResponse;
  curation: Curation | null;
  status: CurationStatus;
  onCopy: () => void;
  onReset: () => void;
}) {
  const total = data.meta.totalMatched;
  const base = Math.min(total, 100);

  return (
    <article aria-labelledby="summary-h" className="mt-12 sm:mt-16">
      <header className="flex flex-col gap-4 border-b border-rule pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="truncate text-sm text-muted">&ldquo;{data.concept}&rdquo; 분석 결과</p>
          <h2
            id="summary-h"
            className="num mt-1 text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em] sm:text-[2.25rem]"
          >
            {total > 0 ? `비슷한 제품 ${fmt(total)}건` : "비슷한 제품을 찾지 못했어요"}
          </h2>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={onCopy} className={btnGhost}>
            <LinkIcon /> 링크 복사
          </button>
          <button type="button" onClick={onReset} className={btnGhost}>
            새로 분석
          </button>
        </div>
      </header>

      {total > 0 && (
        <nav aria-label="결과 바로가기" className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold">
          <a href="#r-summary" className="text-pill underline-offset-4 hover:underline">시장 요약</a>
          {(data.signals?.length ?? 0) > 0 && (
            <a href="#r-signals" className="text-pill underline-offset-4 hover:underline">수요·공급</a>
          )}
          <a href="#r-ingredients" className="text-pill underline-offset-4 hover:underline">원료 구성</a>
          {(data.recognitions?.length ?? 0) > 0 && (
            <a href="#r-recognitions" className="text-pill underline-offset-4 hover:underline">개별인정 원료</a>
          )}
          <a href="#r-products" className="text-pill underline-offset-4 hover:underline">비슷한 제품</a>
        </nav>
      )}

      <section id="r-summary" className="scroll-mt-20 mt-8">
        <div className="flex items-center gap-2">
          <h3 className="text-[15px] font-bold">시장 요약</h3>
          <span className="rounded bg-[#e4efe9] px-1.5 py-0.5 text-[11px] font-bold text-pill">AI 작성</span>
        </div>
        {curation ? (
          <p className="mt-2 max-w-prose text-[17px] leading-[1.8]">{curation.summary}</p>
        ) : status === "loading" ? (
          <div className="mt-3 max-w-prose" aria-label="AI 요약 작성 중">
            <Bar className="h-4 w-full" />
            <Bar className="mt-2 h-4 w-11/12" />
            <Bar className="mt-2 h-4 w-3/5" />
            <p className="mt-2 text-sm text-muted">AI가 요약과 추천 원료 조합을 쓰고 있어요. 아래 데이터는 먼저 볼 수 있어요.</p>
          </div>
        ) : status === "error" ? (
          <p className="mt-2 max-w-prose text-[15px] leading-relaxed text-muted">
            AI 요약을 만들지 못했어요. 아래 원료 구성과 제품 목록은 식약처 데이터라 그대로 볼 수 있어요.
          </p>
        ) : null}
        {data.keywords.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[13px] font-semibold text-muted">분석 키워드</span>
            {data.keywords.map((k) => (
              <span key={k} className="rounded-md bg-white px-2 py-0.5 text-[13px] text-ink ring-1 ring-rule">
                {k}
              </span>
            ))}
          </div>
        )}
      </section>

      {(data.signals?.length ?? 0) > 0 && <SignalsSection signals={data.signals!} />}
      {total > 0 && <IngredientLabel data={data} base={base} curation={curation} status={status} />}
      {(data.recognitions?.length ?? 0) > 0 && <RecognitionSection rows={data.recognitions!} base={base} />}
      {data.products.length > 0 && <ProductList data={data} />}
    </article>
  );
}

/** 건기식 포장의 '영양·기능정보' 표를 닮은 원료 구성표. 위: 식약처 데이터, 아래: AI 추천. */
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
    <section id="r-ingredients" aria-labelledby="label-h" className="scroll-mt-20 mt-12 border-[3px] border-ink bg-white">
      <div className="px-5 pb-3 pt-4 sm:px-7 sm:pt-5">
        <h3 id="label-h" className="text-2xl font-extrabold tracking-[-0.02em] sm:text-[1.75rem]">
          원료 구성
        </h3>
        <p className="num mt-1 text-sm text-muted">
          비슷한 제품 상위 {fmt(base)}개에 실제로 들어간 기능성 원료예요. 같은 원료의 다른 표기는 하나로 묶었고,
          고시형 원료는 식약처가 정한 1일 섭취 기준을 함께 보여 드려요.
        </p>
      </div>
      <div className="border-t-[6px] border-ink" />

      {rows.length > 0 ? (
        <table className="num w-full border-collapse text-[15px]">
          <thead>
            <tr className="border-b-2 border-ink text-left text-xs font-bold">
              <th scope="col" className="py-2 pl-5 pr-2 sm:pl-7">원료</th>
              <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell">사용 제품</th>
              <th scope="col" className="w-[38%] px-2 py-2 sm:w-[30%]">사용 비율</th>
              <th scope="col" className="hidden py-2 pl-2 pr-7 md:table-cell">
                함량 예 <span className="font-normal text-muted">/ 식약처 1일 기준</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.ingredient} className="border-b border-rule last:border-b-0">
                <th scope="row" className="py-2.5 pl-5 pr-2 text-left font-semibold sm:pl-7">
                  {r.ingredient}
                  <span className="mt-0.5 block text-xs font-normal text-muted md:hidden">
                    {fmt(r.count)}개 제품
                    {r.dosageSamples[0] ? `, 함량 예 ${r.dosageSamples[0].amount}` : ""}
                    {r.standard ? ` · 기준 ${r.standard.replace("1일 ", "")}` : ""}
                  </span>
                </th>
                <td className="hidden px-2 py-2.5 text-right sm:table-cell">{fmt(r.count)}개</td>
                <td className="px-2 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="h-2.5 flex-1 bg-[#e3e9e5]">
                      <div className="h-full bg-pill" style={{ width: `${(r.frequency / maxF) * 100}%` }} />
                    </div>
                    <span className="w-10 text-right font-bold">{pct(r.frequency)}</span>
                  </div>
                </td>
                <td className="hidden py-2.5 pl-2 pr-7 md:table-cell">
                  <span className="text-ink">{r.dosageSamples[0]?.amount ?? "–"}</span>
                  {r.standard && <span className="block text-xs text-muted">{r.standard}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="px-5 py-4 text-sm text-muted sm:px-7">집계할 원료 정보가 없어요.</p>
      )}

      {(status === "loading" || suggestions.length > 0) && (
        <>
          <div className="border-t-[6px] border-ink" />
          <div className="px-5 pb-6 pt-4 sm:px-7">
            <div className="flex items-center gap-2">
              <h4 className="text-lg font-extrabold">추천 원료 조합</h4>
              <span className="rounded bg-[#e4efe9] px-1.5 py-0.5 text-[11px] font-bold text-pill">AI 작성</span>
            </div>
            {status === "loading" && suggestions.length === 0 ? (
              <div className="mt-3 space-y-2">
                <Bar className="h-4 w-2/3" />
                <Bar className="h-4 w-1/2" />
              </div>
            ) : (
              <>
                <p className="mt-1 max-w-prose text-sm text-muted">
                  <b className="text-pill">데이터 근거</b>는 위 표에서 실제 사용 비율이 확인된 원료,{" "}
                  <b className="text-[#7a5208]">차별화 후보</b>는 AI가 데이터 밖에서 고른 원료라 따로 검토가 필요해요.
                </p>
                <ul className="mt-4 divide-y divide-rule border-y border-rule">
                  {suggestions.map((s) => {
                    const backed = typeof s.frequency === "number" && s.frequency > 0;
                    return (
                      <li key={s.ingredient} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,13rem)_1fr_auto] sm:items-baseline sm:gap-4">
                        <span className="font-bold">{s.ingredient}</span>
                        <span className="text-[15px] leading-relaxed text-ink/80">
                          {s.reason}
                          {s.dosageHint && <span className="text-muted"> 함량 예 {s.dosageHint}</span>}
                        </span>
                        {backed ? (
                          <span className="num justify-self-start rounded-full bg-[#e4efe9] px-2.5 py-0.5 text-sm font-bold text-pill sm:justify-self-end">
                            데이터 근거 {pct(s.frequency!)}
                          </span>
                        ) : (
                          <span className="justify-self-start rounded-full bg-capsule/25 px-2.5 py-0.5 text-sm font-bold text-[#7a5208] sm:justify-self-end">
                            차별화 후보
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function SignalsSection({ signals }: { signals: Signal[] }) {
  return (
    <section id="r-signals" aria-labelledby="signals-h" className="scroll-mt-20 mt-12">
      <h3 id="signals-h" className="text-2xl font-extrabold tracking-[-0.02em] sm:text-[1.75rem]">
        수요와 공급
      </h3>
      <p className="mt-1 max-w-prose text-sm text-muted">
        이 컨셉의 핵심 원료를 소비자가 얼마나 찾는지(네이버 검색)와, 업계가 얼마나 내놓는지(식약처 신고)를 나란히
        봐요. 변화율은 최근 3개월과 그 전 12개월 월평균을 비교한 값이에요.
      </p>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2">
        {signals.map((s) => (
          <li key={s.keyword} className="rounded-xl border border-rule bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <h4 className="text-lg font-extrabold">{s.keyword}</h4>
              <SignalPill status={s.status} />
            </div>
            <div className="mt-3 flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-muted">네이버 검색 관심</p>
                <p className="mt-0.5 text-lg">
                  <Delta value={s.demandPct} strong />
                </p>
              </div>
              <Sparkline values={s.series.map((p) => p.v)} width={132} height={36} label={`${s.keyword} 최근 24개월 검색 추이`} />
            </div>
            <dl className="num mt-3 grid grid-cols-2 gap-2 border-t border-rule pt-3 text-sm">
              <div>
                <dt className="text-xs text-muted">건기식 신고</dt>
                <dd>
                  월 {s.hfRecent.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}건 <Delta value={s.hfPct} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">일반식품 신고</dt>
                <dd>
                  월 {s.gfRecent.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}건 <Delta value={s.gfPct} />
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecognitionSection({ rows, base }: { rows: RecognitionRow[]; base: number }) {
  return (
    <section id="r-recognitions" aria-labelledby="rec-h" className="scroll-mt-20 mt-14">
      <h3 id="rec-h" className="text-2xl font-extrabold tracking-[-0.02em] sm:text-[1.75rem]">
        비슷한 제품이 쓴 개별인정형 원료
      </h3>
      <p className="mt-1 max-w-prose text-sm text-muted">
        식약처가 특정 업체의 원료로 따로 인정한 기능성 원료예요. 같은 기능성을 내려면 인정받은 업체의 원료를 공급받아야
        하니, 차별화와 원가 검토에 참고하세요.
      </p>
      <ul className="mt-5 divide-y divide-rule border-y-2 border-ink">
        {rows.map((r) => (
          <li key={`${r.recognition_no}-${r.company}`} className="grid gap-1 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-6">
            <div className="min-w-0">
              <p className="font-bold">
                {r.material}
                <span className="num ml-2 text-xs font-semibold text-muted">제{r.recognition_no}호</span>
              </p>
              <p className="mt-0.5 text-sm text-muted">
                인정 업체 {r.company}
                {r.recognized_on ? ` · ${r.recognized_on.slice(0, 7).replace("-", ".")} 인정` : ""}
                {r.daily_intake ? ` · 1일 ${r.daily_intake}` : ""}
              </p>
              {r.function_text && (
                <p className="mt-1 line-clamp-2 text-sm leading-relaxed">{r.function_text.replace(/^[^가-힣A-Za-z0-9]+/, "")}</p>
              )}
            </div>
            <p className="num shrink-0 text-sm sm:text-right">
              <b>이 분석 {r.used_here}개</b>
              <span className="text-muted"> / 상위 {base}개</span>
              <span className="block text-xs text-muted">
                전체 {r.products.toLocaleString("ko-KR")}개 제품 · 최근 1년 {r.products_12m}개 · 제조사 {r.makers}곳
              </span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProductList({ data }: { data: AnalyzeResponse }) {
  return (
    <section id="r-products" aria-labelledby="products-h" className="scroll-mt-20 mt-14">
      <h3 id="products-h" className="text-2xl font-extrabold tracking-[-0.02em] sm:text-[1.75rem]">
        가장 비슷한 제품 {data.products.length}개
      </h3>
      <p className="mt-1 text-sm text-muted">분석 키워드와 많이 겹치는 순서예요. 초록색 태그가 겹친 키워드예요.</p>

      <ol className="mt-5 border-t-2 border-ink">
        {data.products.map((p) => {
          const ings = p.functional_ingredients ?? [];
          return (
            <li key={p.id} className="border-b border-rule py-5">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <h4 className="text-[17px] font-bold leading-snug">
                  {p.product_name ?? "(제품명 없음)"}
                  {p.api_listed === false && (
                    <span className="ml-2 align-middle rounded bg-[#f1f1ef] px-1.5 py-0.5 text-[11px] font-bold text-muted">
                      식약처 목록에서 빠짐
                    </span>
                  )}
                </h4>
                <span className="num shrink-0 text-sm text-muted">
                  {p.manufacturer ?? "제조사 정보 없음"}
                  {p.registered_at ? ` | ${shortDate(p.registered_at)} 신고` : ""}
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
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {p.matched.map((m) => (
                    <span key={m} className="rounded-md bg-[#e4efe9] px-2 py-0.5 text-[13px] font-semibold text-pill">
                      {m}
                    </span>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
