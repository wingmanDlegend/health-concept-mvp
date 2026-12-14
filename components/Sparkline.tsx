/** 작은 추이선. 마지막 3개(최근 3개월)는 진하게, 그 전은 연하게 그린다. */
export default function Sparkline({
  values,
  width = 120,
  height = 32,
  label,
}: {
  values: number[];
  width?: number;
  height?: number;
  label: string;
}) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1e-9);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const step = width / (values.length - 1);
  const pts = values.map((v, i) => [i * step, height - 2 - ((v - min) / span) * (height - 4)] as const);
  const line = (p: readonly (readonly [number, number])[]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const split = Math.max(0, pts.length - 3);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="block overflow-visible">
      <polyline points={line(pts.slice(0, split + 1))} fill="none" stroke="#9fb6ad" strokeWidth="1.5" strokeLinejoin="round" />
      <polyline points={line(pts.slice(split))} fill="none" stroke="#1e5c4a" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.6" fill="#1e5c4a" />
    </svg>
  );
}
