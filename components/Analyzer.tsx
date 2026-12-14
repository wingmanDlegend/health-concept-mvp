"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Analysis } from "@/lib/competition";
import ConceptResult from "./ConceptResult";
import SuggestionCards from "./SuggestionCards";
import type { Suggestion } from "@/lib/suggestions";

type Carried = { focus?: string; seg?: string; from?: string };

const MAX_LEN = 200;


/** 다른 곳(시장 동향 등)에서 이 이벤트를 보내면 해당 컨셉으로 바로 분석한다. */
export const ANALYZE_EVENT = "analyze-concept";
const ANALYZED_KEY = "hfood-analyzed";
// 문서(페이지)마다 새로 정해지는 값: 새로고침하면 바뀐다
const PAGE_ID = Math.random().toString(36).slice(2);

export default function Analyzer({
  suggestions = [],
  suggestionPeriod = "",
  initialQuery = "",
  initialCarried = null,
}: {
  suggestions?: Suggestion[];
  suggestionPeriod?: string;
  initialQuery?: string;
  initialCarried?: Carried | null;
}) {
  const [concept, setConcept] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<{ message: string; query: string } | null>(null);
  const [result, setResult] = useState<Analysis | null>(null);
  const [carried, setCarried] = useState<Carried | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const shareRef = useRef("");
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

  const submit = useCallback(async (raw: string, carry: Carried | null = null) => {
    const text = raw.trim().slice(0, MAX_LEN);
    if (!text || loadingRef.current) return;
    const requestId = ++requestIdRef.current;
    setConcept(text);
    setError(null);
    setResult(null);
    setCarried(carry);
    setLoading(true);
    loadingRef.current = true;
    const qs = new URLSearchParams({ q: text });
    if (carry?.focus) qs.set("focus", carry.focus);
    if (carry?.seg) qs.set("seg", carry.seg);
    if (carry?.from) qs.set("from", carry.from);
    // 주소창에는 분석 내용을 남기지 않는다: 새로고침하면 빈 입력 화면으로 돌아간다.
    // 공유는 '링크 복사'가 이 값으로 주소를 만들어 준다.
    shareRef.current = `${window.location.origin}${window.location.pathname}?${qs.toString()}`;
    try {
      sessionStorage.setItem(ANALYZED_KEY, PAGE_ID);
    } catch {
      /* 무시 */
    }
    window.history.replaceState(null, "", window.location.pathname);
    scrollToOutput();
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ concept: text, ...(carry ?? {}) }),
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
      const data = (await res.json()) as Analysis;
      if (requestId !== requestIdRef.current) return;
      setResult(data);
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

  // 공유 링크(?q=)로 들어오면 바로 분석.
  // 분석을 본 뒤 새로고침하면 처음 화면으로 보낸다 (분석 결과는 주소에 남기지 않으므로).
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    // 분석한 페이지의 표시가 남아 있는데 페이지가 새로 열렸다면 = 분석을 본 뒤 새로고침한 것
    // (다른 메뉴로 이동할 때는 아래 정리 단계에서 표시를 지운다)
    let mark: string | null = null;
    try {
      mark = sessionStorage.getItem(ANALYZED_KEY);
      sessionStorage.removeItem(ANALYZED_KEY);
    } catch {
      /* 저장소를 못 쓰는 환경은 그대로 둔다 */
    }
    if (mark && mark !== PAGE_ID && !initialQuery.trim()) {
      window.location.replace("/");
      return;
    }
    if (initialQuery.trim()) submit(initialQuery, initialCarried);
  }, [initialQuery, initialCarried, submit]);

  // 다른 메뉴로 이동하면 표시를 지운다 (새로고침은 이 정리 단계를 거치지 않는다)
  useEffect(
    () => () => {
      try {
        sessionStorage.removeItem(ANALYZED_KEY);
      } catch {
        /* 무시 */
      }
    },
    []
  );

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
    setCarried(null);
    setConcept("");
    window.history.replaceState(null, "", window.location.pathname);
    try {
      sessionStorage.removeItem(ANALYZED_KEY);
    } catch {
      /* 무시 */
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => inputRef.current?.focus(), 300);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareRef.current || window.location.href);
      setToast("분석 링크를 복사했어요. 이 링크를 열면 같은 분석을 다시 볼 수 있어요");
    } catch {
      setToast("링크를 복사하지 못했어요. 잠시 후 다시 눌러 주세요");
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
          아이디어를 적으면 식약처에 신고된 직접 경쟁 제품을 골라, 검토할 제품 방향과 경쟁 품목,
          먼저 할 일을 정리해 드려요.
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
            placeholder="예: 여성 갱년기 건강을 위한 회화나무 정제"
            rows={3}
            className="mt-3 block w-full resize-y rounded-lg border border-[#b9c4be] bg-paper/40 px-3.5 py-3 text-[17px] leading-relaxed text-ink outline-none transition-colors placeholder:text-[#8f9b95] focus:border-pill focus:bg-white focus-visible:outline-none sm:text-lg"
          />
          <div className="mt-3 flex items-center justify-end gap-3">
            {/* 글자 수는 거의 다 찼을 때만 알려 준다 */}
            {len >= MAX_LEN - 20 && (
              <p role="status" className="num mr-auto text-xs font-semibold text-[#a33a1d]">
                {MAX_LEN - len}자 더 쓸 수 있어요
              </p>
            )}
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

        {suggestions.length > 0 && (
          <div className="mt-6">
            <SuggestionCards
              items={suggestions}
              period={suggestionPeriod}
              disabled={loading}
              onPick={(sg) => submit(sg.query, { focus: sg.keyword, ...(sg.seg ? { seg: sg.seg } : {}) })}
            />
          </div>
        )}
      </section>

      <div ref={outputRef} className="scroll-mt-20" aria-live="polite">
        {loading && <ResultSkeleton concept={concept} elapsed={elapsed} />}

        {error && !loading && (
          <div role="alert" className="mt-12 rounded-xl border border-[#e8b4a6] bg-[#fdf3ef] p-5">
            <p className="font-bold text-[#7a2e16]">분석하지 못했어요</p>
            <p className="mt-1 text-[15px] text-[#7a2e16]">{error.message}</p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => submit(error.query, carried)} className={btnPrimary}>
                다시 시도
              </button>
              <button type="button" onClick={reset} className={btnGhost}>
                새로 분석
              </button>
            </div>
          </div>
        )}

        {result && !loading && (
          <ConceptResult
            data={result}
            carried={carried}
            onCopy={copyLink}
            onReset={reset}
            onClearCarried={() => submit(result.scope.idea, null)}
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
        분석 범위를 정하고, 직접 경쟁 제품을 골라 방향별로 묶고 있어요. 보통 10초 안팎이 걸리고,
        AI 제안은 이어서 채워져요.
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

