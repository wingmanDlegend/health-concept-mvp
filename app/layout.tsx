import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "건기식 컨셉 분석기",
  description:
    "만들고 싶은 건강기능식품 컨셉을 적으면, 식약처 건강기능식품 DB에서 비슷한 제품과 자주 쓰이는 원료를 찾아 정리해 줍니다.",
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
      <body>{children}</body>
    </html>
  );
}
