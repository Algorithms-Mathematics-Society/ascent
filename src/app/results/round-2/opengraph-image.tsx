import { ImageResponse } from "next/og";
import { ROUND_TWO_RESULTS } from "@/content/roundTwoResults";

const [winner] = ROUND_TWO_RESULTS.teams;
const qualified = ROUND_TWO_RESULTS.teams.filter((team) => team.qualified).length;

export const alt = `Ascent 2026 Round 2 results. ${winner.team} finished first at ${winner.milliseconds.toFixed(2)} ms.`;
export const size = { width: 1200, height: 627 };
export const contentType = "image/png";
export const dynamic = "force-static";

// Rendered at build time in the style of the Round 1 card. Figures come from the content file.
export default function Image() {
  return new ImageResponse(
    <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#14283a", color: "white", padding: "58px 70px", border: "12px solid #a9822f" }}>
      <div style={{ display: "flex", justifyContent: "space-between", color: "#e7d3a4", fontSize: 23, letterSpacing: 3 }}><span>ASCENT / 2026</span><span>ROUND 2 RESULTS</span></div>
      <div style={{ display: "flex", flexDirection: "column", fontSize: 88, lineHeight: 1.05, letterSpacing: -4, marginTop: 70 }}><span>Team implementation</span><span>results.</span></div>
      <div style={{ display: "flex", fontSize: 27, color: "#e7d3a4", marginTop: 30 }}>{winner.team} first at {winner.milliseconds.toFixed(2)} ms.</div>
      <div style={{ display: "flex", fontSize: 19, color: "#bdcdd4", marginTop: 14 }}>{qualified} teams through to the codebase finale</div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: "auto", fontSize: 20, color: "#e7d3a4" }}><span>Algorithms &amp; Mathematics Society</span><span>ascent.amshq.in/results/round-2</span></div>
    </div>, size,
  );
}
