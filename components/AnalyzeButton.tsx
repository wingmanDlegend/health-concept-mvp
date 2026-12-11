"use client";

import { ANALYZE_EVENT } from "./Analyzer";

/** 동향 보드의 원료·기능성 이름. 누르면 위 분석기에서 바로 분석한다. */
export default function AnalyzeButton({
  query,
  children,
  className = "",
}: {
  query: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={`"${query}"로 분석하기`}
      onClick={() =>
        window.dispatchEvent(new CustomEvent(ANALYZE_EVENT, { detail: query }))
      }
      className={`text-left font-semibold underline decoration-rule decoration-1 underline-offset-4 hover:text-pill hover:decoration-pill ${className}`}
    >
      {children}
    </button>
  );
}
