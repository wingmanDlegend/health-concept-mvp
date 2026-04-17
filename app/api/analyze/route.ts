import { NextRequest, NextResponse } from "next/server";
import { extractKeywords } from "@/lib/keywords";
import { searchProducts } from "@/lib/matcher";
import { analyzeIngredients } from "@/lib/analyzer";
import { curate } from "@/lib/curator";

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
        { error: "concept 필드가 필요합니다." },
        { status: 400 }
      );
    }

    const keywords = await extractKeywords(concept);
    const all = await searchProducts(keywords);

    const forAnalysis = all.slice(0, 100);
    const ingredients = analyzeIngredients(forAnalysis, 15);

    const curation = await curate(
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
        usedLLM: Boolean(process.env.ANTHROPIC_API_KEY),
      },
    });
  } catch (err: any) {
    console.error("[api/analyze] error:", err);
    return NextResponse.json(
      { error: err?.message ?? "internal error" },
      { status: 500 }
    );
  }
}
