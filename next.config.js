/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async redirects() {
    return [
      // 메뉴 분리 전 주소
      { source: "/trend/:keyword", destination: "/trends/:keyword", permanent: true },
    ];
  },
};

module.exports = nextConfig;
