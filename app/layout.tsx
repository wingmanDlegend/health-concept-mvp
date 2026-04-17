import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "건기식 컨셉 분석기 · MVP",
  description:
    "식약처 건강기능식품 DB(44,000+)를 기반으로 컨셉에 맞는 기존 제품과 상품성 높은 성분을 제안합니다.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
