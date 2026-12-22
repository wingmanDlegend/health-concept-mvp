import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

export const metadata: Metadata = {
  title: "건기식분 | 건강기능식품 분석 플랫폼",
  description:
    "제품 아이디어로 직접 경쟁 제품과 검토할 기획 방향을 정리하고, 식약처 신고와 검색 추이로 시장 동향을 보여 주는 건강기능식품 분석 플랫폼.",
  openGraph: {
    title: "건기식분 | 건강기능식품 분석 플랫폼",
    description: "식약처 품목제조신고 데이터로 보는 건강기능식품 시장과 원료 구성",
    locale: "ko_KR",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <head>
        {/* macOS 는 Apple SD Gothic Neo, 그 외 환경은 Pretendard 로 표시 */}
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
