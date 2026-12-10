import { NextRequest, NextResponse } from "next/server";
import { extractKeywords } from "@/lib/keywords";
import { searchProducts, DatabaseUnavailableError } from "@/lib/matcher";
import { analyzeIngredients } from "@/lib/analyzer";
import { curate, noMatchCuration } from "@/lib/curator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Vercel 서버리스 함수 실행 시간 상한 (초).
// Hobby 플랜에선 60초까지 허용.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const concept = (body?.concept ?? "").toString().trim();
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

    // 매칭 0건이면 LLM 을 부르지 않는다.
    // 데이터가 없는 상태에서 LLM 이 "블루오션" 같은 시장 판단을 지어내는 것을 막기 위함.
    const curation =
      all.length === 0
        ? noMatchCuration()
        : await curate(
            concept,
            keywords,
            forAnalysis.slice(0, 15),
            ingredients,
            all.length
          );

    return NextResponse.json({
      concept,
      keywords,
      products: all.slice(0, 10),
      ingredients,
      curation,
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
