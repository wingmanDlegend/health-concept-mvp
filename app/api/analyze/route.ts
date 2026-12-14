import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { parseScope, ruleScope, type Scope } from "@/lib/scope";
import { analyzeIdea, attachDemand, attachRetailAndRecognitions, decide } from "@/lib/competition";
import { canonicalIngredient } from "@/lib/ingredient-names";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * 아이디어 한 줄 → 시장 범위 → 직접 경쟁군 → 콘셉트 → 투자 판단 (사실 계산까지).
 * AI 서술은 /api/narrative, 기획안은 /api/plan 에서 따로 만든다.
 *
 * 시장 동향에서 넘어온 경우 focus(원료)·seg(단일형/복합형)·from(기간 시작)을 유지한다.
 */
/** 같은 아이디어 문장은 AI에 다시 묻지 않는다 (7일). AI 실패로 규칙만 쓴 결과는 저장하지 않는다. */
const cachedScope = unstable_cache(
  async (idea: string): Promise<Scope> => {
    const s = await parseScope(idea);
    if (s.source !== "ai") throw new Error("규칙 결과는 저장하지 않음");
    return s;
  },
  ["scope-v1"],
  { revalidate: 604800 }
);

async function getScope(idea: string): Promise<Scope> {
  try {
    // 캐시된 객체를 고치지 않도록 복사해서 쓴다
    return structuredClone(await cachedScope(idea));
  } catch {
    return parseScope(idea).catch(() => ruleScope(idea));
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const idea = String(body?.concept ?? "").trim().slice(0, 200);
    if (!idea) return NextResponse.json({ error: "아이디어를 입력해 주세요.", code: "BAD_REQUEST" }, { status: 400 });

    const focus = typeof body?.focus === "string" ? body.focus.trim().slice(0, 30) : "";
    const seg = body?.seg === "single" || body?.seg === "complex" ? body.seg : null;
    const from = typeof body?.from === "string" && /^\d{4}-\d{2}-01$/.test(body.from) ? body.from : null;

    const scope = await getScope(idea);
    if (focus) {
      // 시장 동향에서 고른 원료가 경쟁군 기준이 된다
      scope.ingredientFocus = [canonicalIngredient(focus)];
    }

    const analysis = await analyzeIdea(scope, { fromDate: from, segment: seg });
    await Promise.all([attachDemand(analysis), attachRetailAndRecognitions(analysis).catch((e) => console.error(e))]);
    analysis.decisions = decide(analysis);

    return NextResponse.json(analysis);
  } catch (err: any) {
    console.error("[api/analyze] error:", err);
    const db = /fetch failed|timeout|ECONN|57014/i.test(String(err?.message ?? err?.code ?? ""));
    return NextResponse.json(
      {
        error: db
          ? "건기식 DB 응답이 늦어 분석하지 못했어요. 잠시 후 다시 시도해 주세요."
          : "분석 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.",
        code: db ? "DB_UNAVAILABLE" : "INTERNAL_ERROR",
      },
      { status: db ? 503 : 500 }
    );
  }
}
