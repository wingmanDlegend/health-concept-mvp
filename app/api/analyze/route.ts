import { NextRequest, NextResponse } from "next/server";
import { extractKeywords } from "@/lib/keywords";
import { searchProducts } from "@/lib/matcher";
import { analyzeIngredients } from "@/lib/analyzer";
import { curate } from "@/lib/curator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    const products = await searchProducts(keywords, 80);
    const ingredients = analyzeIngredients(products, 15);
    const curation = await curate(concept, keywords, products, ingredients);

    return NextResponse.json({
      concept,
      keywords,
      products: products.slice(0, 10),
      ingredients,
      curation,
      meta: {
        totalMatched: products.length,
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
