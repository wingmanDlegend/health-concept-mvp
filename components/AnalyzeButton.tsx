import Link from "next/link";

/** 동향 화면의 원료·기능성 이름. 누르면 해당 상세(원료) 또는 기획 방향 분석(기능성)으로 이동한다. */
export default function TermLink({
  href,
  title,
  children,
  className = "",
}: {
  href: string;
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      title={title}
      className={`text-left font-semibold underline decoration-rule decoration-1 underline-offset-4 hover:text-pill hover:decoration-pill ${className}`}
    >
      {children}
    </Link>
  );
}
