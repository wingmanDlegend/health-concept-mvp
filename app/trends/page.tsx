import type { Metadata } from "next";
import TrendBoard from "@/components/TrendBoard";
import SiteHeader, { SiteFooter } from "@/components/SiteHeader";
import { getTrendsForPage } from "@/lib/trends";
import { getSignals, getTopRecognitions } from "@/lib/market";
import { getChanges } from "@/lib/changes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "시장 동향 | 건기식분" };

export default async function TrendsPage() {
  const [{ trends, stale }, signals, recognitions, changes] = await Promise.all([
    getTrendsForPage(),
    getSignals().catch((e) => (console.error("[trends] signals", e), [])),
    getTopRecognitions().catch((e) => (console.error("[trends] recognitions", e), [])),
    getChanges().catch((e) => (console.error("[trends] changes", e), [])),
  ]);
  return (
    <div className="min-h-screen">
      <SiteHeader active="trends" />
      <main id="main" className="mx-auto max-w-5xl px-5 pb-24 sm:px-8">
        <TrendBoard trends={trends} stale={stale} signals={signals} recognitions={recognitions} changes={changes} />
      </main>
      <SiteFooter />
    </div>
  );
}
