import { NextRequest, NextResponse } from "next/server";
import { writePlan } from "@/lib/narrative";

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
  const plan = await writePlan(facts);
  if (!plan) return NextResponse.json({ error: "기획안을 만들지 못했어요." }, { status: 502 });
  return NextResponse.json({ plan });
}
