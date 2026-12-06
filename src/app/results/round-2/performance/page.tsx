import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PerformanceCharts from "@/components/results/roundTwo/PerformanceCharts";
import PerformanceSummary from "@/components/results/roundTwo/PerformanceSummary";
import PerformanceTables from "@/components/results/roundTwo/PerformanceTables";
import RoundTwoHeader from "@/components/results/roundTwo/RoundTwoHeader";
import { garamond } from "@/components/results/roundTwo/garamond";
import { ROUND_TWO_OG_IMAGE } from "@/content/roundTwoResults";
import { ROUND_TWO_PATHS, ROUND_TWO_PERFORMANCE } from "@/content/roundTwoPerformance";

const copy = ROUND_TWO_PERFORMANCE;
const title = "Ascent 2026 · Round 2 performance";

export const metadata: Metadata = {
  title: copy.metaTitle,
  description: copy.metaDescription,
  alternates: { canonical: ROUND_TWO_PATHS.performance },
  openGraph: { title, description: copy.metaDescription, url: ROUND_TWO_PATHS.performance, images: [ROUND_TWO_OG_IMAGE] },
  twitter: { card: "summary_large_image", title, description: copy.metaDescription, images: [ROUND_TWO_OG_IMAGE] },
};

export default function RoundTwoPerformancePage() {
  return (
    <>
      <Navbar page="results" />
      <main id="top" tabIndex={-1} className={garamond.variable}>
        <RoundTwoHeader
          current={ROUND_TWO_PATHS.performance}
          eyebrow={copy.eyebrow}
          title={copy.title}
          titleId="round-two-performance-title"
          lede={copy.lede}
        />
        <PerformanceSummary />
        <PerformanceCharts />
        <PerformanceTables />
      </main>
      <Footer homeHref="/" />
    </>
  );
}
