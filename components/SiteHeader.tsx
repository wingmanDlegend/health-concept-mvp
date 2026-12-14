import Link from "next/link";
import { getDataVersion } from "@/lib/trends";

const fmt = (n: number) => n.toLocaleString("ko-KR");
const krTime = (iso: string) => {
  const d = new Date(iso);
  const fmtDay = (x: Date) => x.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
  const hm = d.toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false });
  return fmtDay(d) === fmtDay(new Date()) ? `오늘 ${hm}` : `${fmtDay(d).replace(/\.$/, "")} ${hm}`;
};

export type Menu = "home" | "analyze" | "trends";

const MENUS: { key: Exclude<Menu, "home">; href: string; label: string }[] = [
  { key: "analyze", href: "/analyze", label: "기획 방향 분석" },
  { key: "trends", href: "/trends", label: "시장 동향" },
];

/** 모든 화면 공통 머리글: 두 메뉴와 자료 기준 */
export default async function SiteHeader({ active }: { active: Menu }) {
  const version = await getDataVersion().catch(() => null);
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2"
      >
        본문으로 건너뛰기
      </a>
      <header className="sticky top-0 z-40 border-b border-rule bg-paper/90 backdrop-blur supports-[backdrop-filter]:bg-paper/75">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-5 sm:px-8">
          <Link href="/" className="flex min-w-0 items-baseline gap-2" aria-label="건기식분 처음 화면">
            <span className="text-[17px] font-extrabold tracking-[-0.02em]">건기식분</span>
            <span className="hidden truncate text-xs font-medium text-muted lg:inline">건강기능식품 분석 플랫폼</span>
          </Link>
          <nav aria-label="주요 메뉴" className="flex h-full items-stretch gap-1 text-[14.5px] font-bold">
            {MENUS.map((m) => {
              const on = active === m.key;
              return (
                <Link
                  key={m.key}
                  href={m.href}
                  aria-current={on ? "page" : undefined}
                  className={`flex items-center border-b-[3px] px-2.5 sm:px-3 ${
                    on ? "border-pill text-ink" : "border-transparent text-muted hover:text-ink"
                  }`}
                >
                  {m.label}
                </Link>
              );
            })}
            {version && (
              <span
                className="num ml-2 hidden items-center gap-1.5 self-center rounded-full border border-rule bg-white px-2.5 py-1 text-xs font-medium text-muted md:inline-flex"
                title="식약처 건강기능식품 품목제조신고 자료"
              >
                <i className="h-1.5 w-1.5 rounded-full bg-pill" aria-hidden="true" />
                제품 {fmt(version.total)}건{version.collectedAt ? ` · ${krTime(version.collectedAt)} 갱신` : ""}
              </span>
            )}
          </nav>
        </div>
      </header>
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-rule">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 px-5 py-8 text-xs leading-relaxed text-muted sm:px-8">
        <p className="text-sm font-extrabold text-ink">
          건기식분 <span className="font-medium text-muted">건강기능식품 분석 플랫폼</span>
        </p>
        <p>
          자료: 식품의약품안전처 건강기능식품 품목제조신고·일반식품 품목제조보고·고시형 원료 기준·기능성 원료인정현황, 네이버 검색어
          추이. 제품 기획 조사용 도구이며 의학적·규제적 판단을 대신하지 않아요. &lsquo;AI 제안&rsquo; 표시가 있는 내용은 반드시 검토 후
          사용하세요.
        </p>
        <p>© 오래핏 주식회사</p>
      </div>
    </footer>
  );
}
