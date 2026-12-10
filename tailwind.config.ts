import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: "#f1f4f1",
        ink: "#17211d",
        pill: "#1e5c4a",
        capsule: "#e9a93a",
        rule: "#c8d1cb",
        muted: "#5d6a64",
      },
      maxWidth: {
        prose: "40rem",
      },
    },
  },
  plugins: [],
};

export default config;
