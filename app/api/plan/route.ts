import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { writePlan } from "@/lib/narrative";

/** 같은 사실 묶음이면 AI를 다시 부르지 않는다 (7일). 실패는 저장하지 않는다. */
const cached = unstable_cache(
  async (facts: unknown) => {
    const out = await writePlan(facts);
    if (!out) throw new Error("AI 결과 없음");
    return out;
  },
  ["plan-v3"],
  { revalidate: 604800 }
);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** 선택한 콘셉트의 사실로 한 장짜리 기획안을 만든다 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 30_000) return NextResponse.json({ error: "요청이 너무 커요." }, { status: 413 });
  let facts: unknown;
  try {
    facts = JSON.parse(raw)?.facts;
  } catch {
    return NextResponse.json({ error: "잘못된 요청이에요." }, { status: 400 });
  }
  if (!facts) return NextResponse.json({ error: "사실 자료가 없어요." }, { status: 400 });
  const plan = await cached(facts).catch(() => null);
  if (!plan) return NextResponse.json({ error: "기획안을 만들지 못했어요." }, { status: 502 });
  return NextResponse.json({ plan });
}
