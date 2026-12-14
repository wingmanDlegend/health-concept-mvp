import type { Metadata } from "next";
import Analyzer from "@/components/Analyzer";
import SiteHeader, { SiteFooter } from "@/components/SiteHeader";
import { getSuggestions, suggestionPeriod } from "@/lib/suggestions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "기획 방향 분석 | 건기식분" };

export default async function AnalyzePage({
  searchParams,
}: {
  searchParams?: { q?: string; focus?: string; seg?: string; from?: string };
}) {
  const suggestions = await getSuggestions().catch((e) => (console.error("[analyze] suggestions", e), []));
  const q = typeof searchParams?.q === "string" ? searchParams.q.slice(0, 200) : "";
  const carried = {
    focus: typeof searchParams?.focus === "string" ? searchParams.focus.slice(0, 30) : undefined,
    seg: searchParams?.seg === "single" || searchParams?.seg === "complex" ? searchParams.seg : undefined,
    from: typeof searchParams?.from === "string" && /^\d{4}-\d{2}-01$/.test(searchParams.from) ? searchParams.from : undefined,
  };
  return (
    <div className="min-h-screen">
      <SiteHeader active="analyze" />
      <main id="main" className="mx-auto max-w-5xl px-5 pb-24 sm:px-8">
        <Analyzer
          initialQuery={q}
          initialCarried={carried.focus || carried.seg || carried.from ? carried : null}
          suggestions={suggestions}
          suggestionPeriod={suggestionPeriod()}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
