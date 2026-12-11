import { NextRequest, NextResponse } from "next/server";
import { extractKeywords } from "@/lib/keywords";
import { searchProducts, DatabaseUnavailableError } from "@/lib/matcher";
import { analyzeIngredients } from "@/lib/analyzer";
import { noMatchCuration } from "@/lib/curator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * 1단계: 키워드 추출 → DB 검색 → 원료 집계까지만 하고 바로 돌려준다.
 * AI 요약(시간이 가장 오래 걸림)은 /api/curate 에서 따로 만든다.
 * 그래서 화면에는 제품 목록과 원료 구성표가 먼저 뜬다.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const concept = (body?.concept ?? "").toString().trim().slice(0, 300);
    if (!concept) {
      return NextResponse.json(
        { error: "컨셉을 입력해 주세요.", code: "BAD_REQUEST" },
        { status: 400 }
      );
    }

    const keywords = await extractKeywords(concept);
    const all = await searchProducts(keywords);

    const forAnalysis = all.slice(0, 100);
    const ingredients = analyzeIngredients(forAnalysis, 15);

    return NextResponse.json({
      concept,
      keywords,
      products: all.slice(0, 10),
      ingredients,
      // 매칭 0건이면 AI 를 부르지 않고 고정 안내를 바로 준다.
      curation: all.length === 0 ? noMatchCuration() : null,
      // /api/curate 에 넘길 재료 (상위 15개 제품의 이름·원료만)
      curationInput:
        all.length === 0
          ? null
          : {
              products: forAnalysis.slice(0, 15).map((p) => ({
                product_name: p.product_name,
                functional_ingredients: (p.functional_ingredients ?? []).slice(0, 5),
              })),
            },
      meta: {
        totalMatched: all.length,
        usedLLM: Boolean(process.env.ANTHROPIC_API_KEY) && all.length > 0,
      },
    });
  } catch (err: any) {
    if (err instanceof DatabaseUnavailableError) {
      console.error("[api/analyze] database unavailable:", err.causeDetail);
      return NextResponse.json(
        {
          error:
            "건기식 DB에 연결하지 못해 분석할 수 없습니다. 잠시 후 다시 시도해 주세요.",
          code: "DB_UNAVAILABLE",
        },
        { status: 503 }
      );
    }
    console.error("[api/analyze] error:", err);
    return NextResponse.json(
      {
        error: "분석 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
        code: "INTERNAL_ERROR",
      },
      { status: 500 }
    );
  }
}
