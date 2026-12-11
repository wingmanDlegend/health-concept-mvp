import { NextRequest, NextResponse } from "next/server";
import { curate } from "@/lib/curator";
import type { IngredientStat } from "@/lib/analyzer";
import type { ScoredProduct } from "@/lib/matcher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * 2단계: /api/analyze 결과를 받아 AI 요약과 추천 조합을 만든다.
 * 입력은 브라우저가 1단계 응답을 그대로 넘겨준 것이므로 크기를 잘라서 쓴다.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const concept = str(body?.concept, 300);
    const keywords = arr(body?.keywords, 8).map((k) => str(k, 40));
    const totalMatched = Math.max(0, Math.min(Number(body?.totalMatched) || 0, 100000));

    const products = arr(body?.products, 15).map((p: any) => ({
      product_name: str(p?.product_name, 120),
      functional_ingredients: arr(p?.functional_ingredients, 5).map((i) => str(i, 60)),
    })) as unknown as ScoredProduct[];

    const ingredients: IngredientStat[] = arr(body?.ingredients, 15).map((s: any) => ({
      ingredient: str(s?.ingredient, 60),
      count: Math.max(0, Number(s?.count) || 0),
      frequency: Math.max(0, Math.min(Number(s?.frequency) || 0, 1)),
      dosageSamples: arr(s?.dosageSamples, 2).map((d: any) => ({
        amount: str(d?.amount, 40),
      })),
    }));

    if (!concept || totalMatched === 0) {
      return NextResponse.json(
        { error: "요약할 분석 결과가 없습니다.", code: "BAD_REQUEST" },
        { status: 400 }
      );
    }

    const curation = await curate(concept, keywords, products, ingredients, totalMatched);
    return NextResponse.json({ curation });
  } catch (err) {
    console.error("[api/curate] error:", err);
    return NextResponse.json(
      { error: "AI 요약을 만들지 못했습니다.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}

function str(v: unknown, max: number): string {
  return (typeof v === "string" ? v : String(v ?? "")).trim().slice(0, max);
}

function arr(v: unknown, max: number): any[] {
  return Array.isArray(v) ? v.slice(0, max) : [];
}
