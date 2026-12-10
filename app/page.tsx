"use client";

import { useState } from "react";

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
  curation: {
    summary: string;
    ingredientSuggestions: Array<{
      ingredient: string;
      reason: string;
      frequency?: number;
      dosageHint?: string;
    }>;
  };
  meta: { totalMatched: number; usedLLM: boolean };
};

const EXAMPLES = [
  "눈 건강을 챙기고 싶은 40대 직장인용 종합 영양제",
  "수험생을 위한 집중력 & 피로개선 기능성",
  "여성 갱년기 호르몬 밸런스 지원",
  "운동 수행 능력 향상 + 근육 회복",
];

export default function Page() {
  const [concept, setConcept] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);

  async function submit(text: string) {
    setError(null);
    setResult(null);
    setLoading(true);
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
      setResult(data);
    } catch (e: any) {
      setError(e?.message ?? "요청 실패");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen px-4 py-10 sm:py-14">
      <div className="mx-auto max-w-4xl">
        <header className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900">
            건기식 컨셉 분석기
          </h1>
          <p className="mt-2 text-slate-600">
            식약처 건강기능식품 DB(약 44,000건)를 참조해, 당신이 만들고 싶은
            컨셉에 맞는 <b>기존 제품</b>과 <b>상품성 높은 성분</b>을 제안합니다.
          </p>
        </header>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!loading && concept.trim()) submit(concept.trim());
          }}
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
        >
          <label className="block text-sm font-medium text-slate-700">
            만들고 싶은 건기식 컨셉
          </label>
          <textarea
            value={concept}
            onChange={(e) => setConcept(e.target.value)}
            placeholder="예: 눈 건강을 챙기고 싶은 40대 직장인용 종합 영양제"
            rows={3}
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 outline-none focus:border-slate-500"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button
                type="button"
                key={ex}
                onClick={() => setConcept(ex)}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-600 hover:bg-slate-100"
              >
                {ex}
              </button>
            ))}
          </div>
          <div className="mt-4 flex items-center gap-3">
            <button
              type="submit"
              disabled={loading || !concept.trim()}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {loading ? "분석 중…" : "분석하기"}
            </button>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        {result && <ResultView data={result} />}

        <footer className="mt-16 text-xs text-slate-400">
          Data source: 식품안전나라 건강기능식품 원료·품목 공개자료 (MFDS).
          이 서비스는 개발/리서치 용도이며 의학적 조언이 아닙니다.
        </footer>
      </div>
    </main>
  );
}

function ResultView({ data }: { data: AnalyzeResponse }) {
  return (
    <div className="mt-8 space-y-8">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">컨셉 요약</h2>
          <span className="text-xs text-slate-500">
            총 {data.meta.totalMatched.toLocaleString()}건 매칭 ·{" "}
            {data.meta.usedLLM ? "LLM 활성" : "키워드 전용"}
          </span>
        </div>
        <p className="mt-2 text-slate-700">{data.curation.summary}</p>
        {data.keywords.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {data.keywords.map((k) => (
              <span
                key={k}
                className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700"
              >
                #{k}
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">
          1. 컨셉에 맞는 기존 건기식 제안
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          DB에서 매칭 점수가 높은 상위 {data.products.length}개 제품입니다.
        </p>
        <ul className="mt-4 divide-y divide-slate-100">
          {data.products.map((p) => (
            <li key={p.id} className="py-3">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <a
                      href={p.detail_url ?? "#"}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate font-medium text-slate-900 hover:underline"
                    >
                      {p.product_name ?? "(이름 없음)"}
                    </a>
                    <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700">
                      score {p.score}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {p.manufacturer ?? "-"} · {p.functionality ?? "기능성 미등록"}
                  </div>
                  {(p.functional_ingredients ?? []).length > 0 && (
                    <div className="mt-1 text-xs text-slate-600">
                      원료: {(p.functional_ingredients ?? []).slice(0, 6).join(", ")}
                      {(p.functional_ingredients ?? []).length > 6 ? " 외" : ""}
                    </div>
                  )}
                </div>
              </div>
            </li>
          ))}
          {data.products.length === 0 && (
            <li className="py-4 text-sm text-slate-500">
              매칭된 제품이 없습니다. 컨셉을 더 구체화해 보세요.
            </li>
          )}
        </ul>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">
          2. 상품성 높은 성분 제안
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          유사 컨셉 제품에서 자주 쓰이는 성분 빈도 + LLM 큐레이션 결과입니다.
        </p>

        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-800">
              LLM 추천 (주력 + 차별화)
            </h3>
            <ul className="mt-2 space-y-2">
              {data.curation.ingredientSuggestions.map((s) => (
                <li
                  key={s.ingredient}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-900">
                      {s.ingredient}
                    </span>
                    {typeof s.frequency === "number" && s.frequency > 0 && (
                      <span className="text-xs text-slate-500">
                        {(s.frequency * 100).toFixed(0)}%
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{s.reason}</p>
                  {s.dosageHint && (
                    <p className="mt-1 text-xs text-slate-500">
                      예시 함량: {s.dosageHint}
                    </p>
                  )}
                </li>
              ))}
              {data.curation.ingredientSuggestions.length === 0 && (
                <li className="text-sm text-slate-500">
                  추천 성분이 없습니다.
                </li>
              )}
            </ul>
          </div>

          {data.ingredients.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-slate-800">
              데이터 기반 빈도 Top {data.ingredients.length}
            </h3>
            <ul className="mt-2 space-y-1">
              {data.ingredients.map((s) => (
                <li
                  key={s.ingredient}
                  className="flex items-center justify-between rounded-md px-2 py-1 hover:bg-slate-50"
                >
                  <span className="text-sm text-slate-800">{s.ingredient}</span>
                  <span className="text-xs text-slate-500">
                    {s.count}건 · {(s.frequency * 100).toFixed(1)}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
          )}
        </div>
      </section>
    </div>
  );
}
