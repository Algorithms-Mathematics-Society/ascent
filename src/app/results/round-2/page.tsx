import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import RoundTwoHeader from "@/components/results/roundTwo/RoundTwoHeader";
import Standings from "@/components/results/roundTwo/Standings";
import { garamond } from "@/components/results/roundTwo/garamond";
import { ROUND_TWO_OG_IMAGE, ROUND_TWO_RESULTS } from "@/content/roundTwoResults";
import { ROUND_TWO_PATHS } from "@/content/roundTwoPerformance";

const title = "Ascent 2026 · Round 2 results";
const description = ROUND_TWO_RESULTS.metaDescription;

export const metadata: Metadata = {
  title: "Round 2 results | Ascent 2026",
  description,
  alternates: { canonical: ROUND_TWO_PATHS.standings },
  openGraph: { title, description, url: ROUND_TWO_PATHS.standings, images: [ROUND_TWO_OG_IMAGE] },
  twitter: { card: "summary_large_image", title, description, images: [ROUND_TWO_OG_IMAGE] },
};

export default function RoundTwoResultsPage() {
  return (
    <>
      <Navbar page="results" />
      <main id="top" tabIndex={-1} className={garamond.variable}>
        <RoundTwoHeader
          current={ROUND_TWO_PATHS.standings}
          eyebrow={ROUND_TWO_RESULTS.eyebrow}
          title={ROUND_TWO_RESULTS.title}
          titleId="round-two-title"
          lede={ROUND_TWO_RESULTS.lede}
        >
          <p className="mt-6 max-w-2xl rounded-r-control border-l-2 border-ascent-gold bg-ascent-surface-subtle px-4 py-3 text-base leading-7 text-ascent-ink">
            {ROUND_TWO_RESULTS.congratulations}
          </p>
        </RoundTwoHeader>
        <Standings />
      </main>
      <Footer homeHref="/" />
    </>
  );
}
