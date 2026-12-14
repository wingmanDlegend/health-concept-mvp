import type { SignalStatus } from "@/lib/market";

const LABEL: Record<SignalStatus, string> = {
  opportunity: "수요가 공급보다 빠름",
  growing: "동반 성장",
  overheated: "공급 과열 주의",
  cooling: "둔화",
  steady: "보합",
};

const STYLE: Record<SignalStatus, string> = {
  opportunity: "bg-[#e4efe9] text-pill ring-pill/30",
  growing: "bg-[#eef3f0] text-[#2c5b4c] ring-rule",
  overheated: "bg-capsule/20 text-[#7a5208] ring-capsule/40",
  cooling: "bg-[#f1f1ef] text-muted ring-rule",
  steady: "bg-white text-muted ring-rule",
};

export default function SignalPill({ status }: { status: SignalStatus }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${STYLE[status]}`}>
      {LABEL[status]}
    </span>
  );
}

/** "+26%" / "−8%" / "–" */
export function Delta({ value, strong = false }: { value: number | null; strong?: boolean }) {
  if (value == null) return <span className="text-muted">–</span>;
  const up = value > 0;
  const cls = value === 0 ? "text-muted" : up ? "text-pill" : "text-[#a33a1d]";
  return (
    <span className={`num ${strong ? "font-bold" : "font-semibold"} ${cls}`}>
      {up ? "+" : value < 0 ? "−" : ""}
      {Math.abs(value)}%
    </span>
  );
}
