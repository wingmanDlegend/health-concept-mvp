import Link from "next/link";
import type { Suggestion } from "@/lib/suggestions";

const TONE: Record<Suggestion["signal"], string> = {
  "수요가 공급보다 빠름": "bg-[#fbeed3] text-[#7a5310]",
  "수요·공급 동반 성장": "bg-[#e4efe9] text-pill",
  "신고 급증": "bg-[#eef0e6] text-[#4f5a24]",
};

/**
 * 시장 동향으로 고른 기획 방향 예시.
 * onPick이 있으면 같은 화면에서 바로 분석하고(기획 방향 분석 화면), 없으면 분석 화면으로 이동한다(처음 화면).
 */
export default function SuggestionCards({
  items,
  period,
  onPick,
  disabled,
}: {
  items: Suggestion[];
  period: string;
  onPick?: (s: Suggestion) => void;
  disabled?: boolean;
}) {
  if (items.length === 0) return null;
  const aiWritten = items.some((s) => s.source === "ai");
  return (
    <div>
      <p className="text-[13px] font-bold text-muted">최근 시장 동향으로 고른 기획 방향</p>
      <ul className="mt-2 grid gap-2.5 sm:grid-cols-2">
        {items.map((s) => {
          const body = (
            <>
              <span className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded px-1.5 py-0.5 text-[11.5px] font-bold ${TONE[s.signal]}`}>{s.signal}</span>
                {s.target && <span className="text-[12.5px] text-muted">{s.target}</span>}
              </span>
              <span className="mt-1.5 block text-[15.5px] font-bold leading-snug group-hover:underline group-hover:underline-offset-4">
                {s.concept}
              </span>
              <span className="num mt-1 block text-[12.5px] text-muted">{s.basis.join(" · ")}</span>
            </>
          );
          const cls =
            "group block h-full w-full rounded-lg border border-rule bg-white px-3.5 py-3 text-left transition-colors hover:border-ink disabled:opacity-50";
          return (
            <li key={s.keyword}>
              {onPick ? (
                <button type="button" className={cls} disabled={disabled} onClick={() => onPick(s)}>
                  {body}
                </button>
              ) : (
                <Link href={s.href} className={cls}>
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[12px] leading-relaxed text-muted">
        {period} 기준으로 검색과 식약처 신고가 늘어난 원료와, 그 증가를 이끈 제품군을 바탕으로 골랐어요.
        {aiWritten ? " 콘셉트 문장은 AI가 다듬었어요." : ""} 판매 자료는 반영되지 않아 성장 신호이지 성공 보장은 아니에요.
      </p>
    </div>
  );
}
