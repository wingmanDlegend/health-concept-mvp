import Link from "next/link";
import { currentWindow, productsFor, segmentize, type Window } from "@/lib/changes";
import { canonicalIngredient } from "@/lib/ingredient-names";

export const dynamic = "force-dynamic";

const f1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("ko-KR");
const ym = (d: string) => d.slice(0, 7).replace("-", ".");
const isMonth = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-01$/.test(s);

function monthShift(base: string, n: number) {
  const [y, m] = base.slice(0, 7).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}

export async function generateMetadata({ params }: { params: { keyword: string } }) {
  return { title: `${decodeURIComponent(params.keyword)} 신고 변화 | 건기식분` };
}

/**
 * 시장 동향의 변화 하나를 눌렀을 때: 기간·비교 기준·제품군 조건을 그대로 유지한 채
 * 어떤 제품군에서 변화가 나왔는지, 대표 제품은 무엇인지 보여 주고 기획 방향 분석으로 이어 준다.
 */
export default async function TrendPage({
  params,
  searchParams,
}: {
  params: { keyword: string };
  searchParams: { from?: string; recent?: string; to?: string; seg?: string; shape?: string };
}) {
  const keyword = decodeURIComponent(params.keyword).slice(0, 30);
  const def = currentWindow();
  const w: Window = {
    baseFrom: isMonth(searchParams.from) ? searchParams.from : def.baseFrom,
    recentFrom: isMonth(searchParams.recent) ? searchParams.recent : def.recentFrom,
    to: isMonth(searchParams.to) ? searchParams.to : def.to,
    recentLabel: "",
    baseLabel: "",
  };
  w.recentLabel = `${ym(w.recentFrom)}~${ym(w.to)}`;
  w.baseLabel = `${ym(w.baseFrom)}~${ym(monthShift(w.recentFrom, -1))}`;
  const seg = searchParams.seg === "single" || searchParams.seg === "complex" ? searchParams.seg : null;
  const segName = seg === "single" ? "단일형" : seg === "complex" ? "복합형" : null;
  const shape = typeof searchParams.shape === "string" ? searchParams.shape.slice(0, 20) : null;

  let rows: Awaited<ReturnType<typeof productsFor>> = [];
  let failed = false;
  try {
    rows = (await productsFor(keyword, w.baseFrom)).filter((r) => r.api_listed !== false && !/수출/.test(r.product_name));
  } catch (e) {
    console.error("[trend]", e);
    failed = true;
  }
  const all = segmentize(rows, w, keyword);
  const scoped = rows.filter((r) => (!segName || all.kind(r) === segName) && (!shape || (r.product_shape ?? "미상") === shape));
  const sc = segmentize(scoped, w, keyword);
  const recent = scoped.filter(sc.inRecent).sort((a, b) => b.registered_at.localeCompare(a.registered_at));

  // 대표 제품: 최근 3개월 신고 중 이 제품군에서 가장 흔한 원료 조합에 가까운 것
  const kw = canonicalIngredient(keyword);
  const compCount = new Map<string, number>();
  for (const r of recent) for (const i of new Set((r.functional_ingredients ?? []).map(canonicalIngredient))) if (i !== kw) compCount.set(i, (compCount.get(i) ?? 0) + 1);
  const topComp = [...compCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const core = new Set(topComp.slice(0, 3).map(([n]) => n));
  const score = (r: (typeof recent)[number]) => {
    const s = (r.functional_ingredients ?? []).map(canonicalIngredient);
    return s.filter((x) => core.has(x)).length - Math.abs(s.length - (segName === "단일형" ? 1 : 1 + core.size)) * 0.3;
  };
  const reps = [...recent].sort((a, b) => score(b) - score(a)).slice(0, 3);

  const qs = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams({ from: w.baseFrom, recent: w.recentFrom, to: w.to });
    if (seg) p.set("seg", seg);
    if (shape) p.set("shape", shape);
    for (const [k, v] of Object.entries(extra)) v == null ? p.delete(k) : p.set(k, v);
    return `?${p.toString()}`;
  };
  // 기획 방향 분석: 같은 원료·제품군 조건, 콘셉트 비교가 가능하도록 최근 24개월 신고
  const analyzeFrom = monthShift(w.to, -23);
  const analyzeHref = `/?${new URLSearchParams({
    q: `${keyword}${segName ? ` ${segName}` : ""} 제품`,
    focus: keyword,
    ...(seg ? { seg } : {}),
    from: analyzeFrom,
  }).toString()}#analyze`;

  const total = sc.total;
  const up = total.delta >= 0;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-rule bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/" className="flex items-baseline gap-2">
            <span className="text-[17px] font-extrabold tracking-[-0.02em]">건기식분</span>
            <span className="hidden text-xs font-medium text-muted sm:inline">건강기능식품 분석 플랫폼</span>
          </Link>
          <Link href="/#trends" className="rounded-md px-2.5 py-1.5 text-sm font-semibold hover:bg-white">
            시장 동향으로
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-24 pt-10 sm:px-8">
        <p className="text-sm text-muted">
          <Link href="/#trends" className="underline underline-offset-4">시장 동향</Link> · 신고 변화
        </p>
        <h1 className="mt-1 text-[1.875rem] font-extrabold leading-tight tracking-[-0.03em] sm:text-[2.5rem]">
          {keyword}
          {segName ? ` ${segName}` : ""}
          {shape ? ` · ${shape}` : ""}
        </h1>
        <p className="num mt-2 text-[15px] text-muted">
          최근 3개월 {w.recentLabel} · 비교 기준 그 전 12개월 {w.baseLabel} · 식약처 목록에 있는 국내 제품
        </p>

        {failed ? (
          <p role="alert" className="mt-8 rounded-lg bg-[#fdf3ef] p-4 text-[#7a2e16]">
            제품 자료를 불러오지 못했어요. 잠시 후 새로고침해 주세요.
          </p>
        ) : (
          <>
            <section className="mt-8 grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-rule bg-white p-4">
                <p className="text-[13px] font-bold text-muted">월평균 신고</p>
                <p className="num mt-1 text-[1.5rem] font-extrabold">
                  {f1(total.baseAvg)} → {f1(total.recentAvg)}건
                </p>
                <p className={`num text-sm font-bold ${up ? "text-pill" : "text-[#9a3b1d]"}`}>
                  {total.baseAvg > 0 ? `${up ? "+" : ""}${Math.round((total.recentAvg / total.baseAvg - 1) * 100)}%` : "그 전 신고 없음"}
                </p>
              </div>
              <div className="rounded-xl border border-rule bg-white p-4">
                <p className="text-[13px] font-bold text-muted">최근 3개월 신고</p>
                <p className="num mt-1 text-[1.5rem] font-extrabold">{total.recentN}건</p>
                <p className="num text-sm text-muted">비교 기간 전체 {scoped.length}건</p>
              </div>
              <div className="rounded-xl border border-rule bg-white p-4">
                <p className="text-[13px] font-bold text-muted">변화를 이끈 제품군</p>
                <p className="mt-1 text-[1.5rem] font-extrabold">{segName ?? sc.driver?.name ?? "–"}</p>
                <p className="num text-sm text-muted">
                  {sc.driver && !segName ? `월평균 ${f1(sc.driver.baseAvg)} → ${f1(sc.driver.recentAvg)}건` : "선택한 제품군"}
                </p>
              </div>
            </section>

            <section className="mt-12" aria-labelledby="seg-h">
              <h2 id="seg-h" className="border-b border-ink pb-2 text-[1.25rem] font-extrabold">
                어느 제품군에서 늘었나
              </h2>
              <p className="mt-2 text-sm text-muted">
                행을 누르면 기간과 비교 기준을 그대로 둔 채 그 제품군만 볼 수 있어요. 단일형은 기능성 원료가 {keyword} 하나뿐인 제품이에요.
              </p>
              <div className="mt-3 grid gap-8 md:grid-cols-2">
                <table className="num w-full border-collapse text-[14px]">
                  <thead>
                    <tr className="border-b border-rule text-left text-[12.5px] text-muted">
                      <th className="py-2 font-bold">구성</th>
                      <th className="py-2 text-right font-bold">그 전 월평균</th>
                      <th className="py-2 text-right font-bold">최근 월평균</th>
                      <th className="py-2 text-right font-bold">최근 3개월</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-rule">
                      <td className="py-2">
                        <Link href={qs({ seg: null })} className={`underline-offset-4 hover:underline ${!seg ? "font-extrabold" : ""}`}>전체</Link>
                      </td>
                      <td className="py-2 text-right">{f1(all.total.baseAvg)}</td>
                      <td className="py-2 text-right">{f1(all.total.recentAvg)}</td>
                      <td className="py-2 text-right">{all.total.recentN}건</td>
                    </tr>
                    {all.segments.map((s) => {
                      const key = s.name === "단일형" ? "single" : "complex";
                      return (
                        <tr key={s.name} className="border-b border-rule">
                          <td className="py-2">
                            <Link href={qs({ seg: key })} className={`text-pill underline underline-offset-4 ${seg === key ? "font-extrabold" : ""}`}>
                              {s.name}
                            </Link>
                          </td>
                          <td className="py-2 text-right">{f1(s.baseAvg)}</td>
                          <td className="py-2 text-right">{f1(s.recentAvg)}</td>
                          <td className="py-2 text-right">{s.recentN}건</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <table className="num w-full border-collapse text-[14px]">
                  <thead>
                    <tr className="border-b border-rule text-left text-[12.5px] text-muted">
                      <th className="py-2 font-bold">제형{segName ? ` (${segName})` : ""}</th>
                      <th className="py-2 text-right font-bold">그 전 월평균</th>
                      <th className="py-2 text-right font-bold">최근 월평균</th>
                    </tr>
                  </thead>
                  <tbody>
                    {segmentize(rows.filter((r) => !segName || all.kind(r) === segName), w, keyword).shapes.map((s) => (
                      <tr key={s.name} className="border-b border-rule">
                        <td className="py-2">
                          <Link href={qs({ shape: shape === s.name ? null : s.name })} className={`text-pill underline underline-offset-4 ${shape === s.name ? "font-extrabold" : ""}`}>
                            {s.name}
                          </Link>
                        </td>
                        <td className="py-2 text-right">{f1(s.baseAvg)}</td>
                        <td className="py-2 text-right">{f1(s.recentAvg)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {segName !== "단일형" && topComp.length > 0 && (
                <p className="num mt-4 text-[14px]">
                  최근 3개월 {segName ?? ""} 신고에서 {keyword}와 함께 쓴 원료: {topComp.map(([n, k]) => `${n} ${k}건`).join(", ")}
                </p>
              )}
            </section>

            <section className="mt-12" aria-labelledby="rep-h">
              <h2 id="rep-h" className="border-b border-ink pb-2 text-[1.25rem] font-extrabold">
                대표 제품
              </h2>
              <p className="mt-2 text-sm text-muted">
                최근 3개월 신고 중 이 제품군에서 흔한 원료 구성에 가장 가까운 제품이에요. 판매 여부와 판매가는 아직 확인하지 못했어요.
              </p>
              {reps.length === 0 ? (
                <p className="mt-4 text-[15px]">최근 3개월에 신고된 제품이 없어요.</p>
              ) : (
                <ul className="mt-4 grid gap-4 md:grid-cols-3">
                  {reps.map((r) => (
                    <li key={r.id} className="rounded-xl border border-rule bg-white p-4">
                      <p className="font-bold">{r.product_name}</p>
                      <p className="num mt-1 text-[13px] text-muted">
                        {r.manufacturer} · {ym(r.registered_at)} · {r.product_shape ?? "제형 미상"}
                      </p>
                      <p className="mt-2 text-[13.5px]">{(r.functional_ingredients ?? []).map(canonicalIngredient).join(", ")}</p>
                    </li>
                  ))}
                </ul>
              )}
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-bold text-pill">최근 3개월 신고 {recent.length}건 모두 보기</summary>
                <ul className="mt-2 divide-y divide-rule border-y border-rule">
                  {recent.map((r) => (
                    <li key={r.id} className="num py-2 text-[14px]">
                      <span className="font-semibold">{r.product_name}</span>
                      <span className="text-muted"> · {r.manufacturer} · {ym(r.registered_at)} · {r.product_shape ?? "–"}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </section>

            <section className="mt-12 rounded-xl border-[3px] border-ink bg-white p-5 sm:p-6">
              <h2 className="text-[1.25rem] font-extrabold">이 제품군으로 기획 방향 보기</h2>
              <p className="mt-1 max-w-prose text-[15px] text-muted">
                {keyword}
                {segName ? ` ${segName}` : ""} 제품을 직접 경쟁군으로 두고, 방향별 경쟁 품목과 사양, 먼저 할 일을 정리해요. 콘셉트 간 신고 추세를 비교하려고 최근 24개월({ym(analyzeFrom)} 이후) 신고를 써요.
              </p>
              <Link
                href={analyzeHref}
                className="mt-4 inline-flex min-h-[44px] items-center rounded-lg bg-pill px-5 text-[15px] font-bold text-white hover:bg-[#174a3c]"
              >
                기획 방향 분석하기
              </Link>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
