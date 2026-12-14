import Link from "next/link";
import type { Suggestion } from "@/lib/suggestions";

const TONE: Record<Suggestion["signal"], string> = {
  "수요·공급 동반 성장": "bg-[#e4efe9] text-pill",
  "수요가 공급보다 빠름": "bg-[#fbeed3] text-[#7a5310]",
  "신고 급증": "bg-[#eef0e6] text-[#4f5a24]",
};

/**
 * 시장 동향으로 고른 기획 방향.
 * 카드 하나가 콘셉트 하나: 이름 → 누구에게·무엇을·어떻게 → 왜 지금(사실) → 분석 버튼.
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
    <section aria-labelledby="sg-h">
      <h2 id="sg-h" className="text-[15px] font-bold">
        지금 검토해 볼 만한 기획 방향
      </h2>
      <p className="mt-0.5 text-[13px] text-muted">
        {period}로 검색과 식약처 신고가 움직인 원료를 골라, 늘어난 제품군을 바탕으로 콘셉트를 세웠어요.
      </p>
      <ul className="mt-3 grid gap-3 md:grid-cols-2">
        {items.map((s) => {
          const action = (
            <span className="inline-flex items-center gap-1 text-[14px] font-bold text-pill group-hover:underline group-hover:underline-offset-4">
              이 콘셉트로 분석하기
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          );
          const body = (
            <>
              <span className={`inline-block rounded px-1.5 py-0.5 text-[12px] font-bold ${TONE[s.signal]}`}>{s.signalLabel}</span>
              <span className="mt-2 block text-[17px] font-extrabold leading-snug tracking-[-0.01em]">{s.concept}</span>
              {s.pitch && <span className="mt-1.5 block text-[14px] leading-relaxed text-ink">{s.pitch}</span>}
              <span className="mt-3 grid grid-cols-[4.5rem_1fr] gap-y-1 text-[13px]">
                {s.target && (
                  <>
                    <span className="text-muted">누구에게</span>
                    <span>{s.target}</span>
                  </>
                )}
                {s.benefit && (
                  <>
                    <span className="text-muted">무엇을</span>
                    <span>{s.benefit}</span>
                  </>
                )}
                <span className="text-muted">구성·제형</span>
                <span>{s.format}</span>
              </span>
              <span className="mt-3 block border-t border-rule pt-2.5 text-[13px] leading-relaxed">
                <span className="font-bold">왜 지금</span> <span className="num text-muted">{s.why}</span>
              </span>
              <span className="mt-3 block">{action}</span>
            </>
          );
          const cls =
            "group flex h-full w-full flex-col rounded-xl border border-rule bg-white p-4 text-left transition-colors hover:border-ink disabled:opacity-50";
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
        &lsquo;왜 지금&rsquo;은 자료에서 계산한 값이에요.{aiWritten ? " 콘셉트 이름과 설명은 AI가 이 값을 바탕으로 썼어요." : ""} 판매 자료는
        반영되지 않아 성장 신호이지 성공 보장은 아니에요.
      </p>
    </section>
  );
}
