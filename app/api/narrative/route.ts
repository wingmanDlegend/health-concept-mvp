import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { writeNarrative } from "@/lib/narrative";

/** 같은 사실 묶음이면 AI를 다시 부르지 않는다 (7일). 실패는 저장하지 않는다. */
const cached = unstable_cache(
  async (facts: unknown) => {
    const out = await writeNarrative(facts);
    if (!out) throw new Error("AI 결과 없음");
    return out;
  },
  ["narrative-v1"],
  { revalidate: 604800 }
);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** 사실 묶음을 받아 AI 서술(콘셉트 한 문장·구매 이유·차별화·투자 판단 이유)을 만든다 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 40_000) return NextResponse.json({ error: "요청이 너무 커요." }, { status: 413 });
  let facts: unknown;
  try {
    facts = JSON.parse(raw)?.facts;
  } catch {
    return NextResponse.json({ error: "잘못된 요청이에요." }, { status: 400 });
  }
  if (!facts) return NextResponse.json({ error: "사실 자료가 없어요." }, { status: 400 });
  const narrative = await cached(facts).catch(() => null);
  if (!narrative) return NextResponse.json({ error: "AI 서술을 만들지 못했어요." }, { status: 502 });
  return NextResponse.json({ narrative });
}
