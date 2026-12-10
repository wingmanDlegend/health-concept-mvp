import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * DB 연결 상태 확인 + Supabase 자동 일시정지 방지용 엔드포인트.
 *
 * Supabase 무료 플랜은 일정 기간 요청이 없으면 프로젝트를 자동으로 일시정지한다.
 * vercel.json 의 cron 이 하루 한 번 이 엔드포인트를 호출해 DB 에 가벼운 조회를 보낸다.
 * (Vercel cron 은 Production 배포에서만 실행된다.)
 */
export async function GET() {
  const startedAt = Date.now();
  const { error } = await supabase
    .from("health_foods")
    .select("id")
    .limit(1);

  if (error) {
    console.error("[api/health] supabase error:", error);
    return NextResponse.json(
      { ok: false, db: "unavailable", ms: Date.now() - startedAt },
      { status: 503 }
    );
  }

  return NextResponse.json({ ok: true, db: "ok", ms: Date.now() - startedAt });
}
