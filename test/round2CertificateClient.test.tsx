import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import CertificateReady from "@/components/certificates/CertificateReady";
import { SessionFooter } from "@/components/certificates/Round2Result";
import type { CertificateSummary } from "@/components/certificates/certificateRequest";

const summary: CertificateSummary = {
  name: "Test Participant", rank: 43, tier: "round2", verificationCode: "ABCD-EFGH",
  verifyUrl: "https://ascent.amshq.in/v/ABCD-EFGH", filename: "round2.png", issuedOn: "12 December 2026",
};
const renderCard = (value: CertificateSummary) => renderToStaticMarkup(
  <CertificateReady summary={value} image={null} onAnnounce={() => {}} />,
);

describe("Round 2 certificate cards", () => {
  it("shows achievement and Round 2 download/verification links without a rank claim", () => {
    const markup = renderCard(summary);
    expect(markup).toContain("Competed in Round 2.");
    expect(markup).not.toContain("rank No.");
    expect(markup).toContain('/api/certificates/download?cert=round2');
    expect(markup).toContain(summary.verifyUrl);
    expect(markup).toContain("issueMonth=12");
    expect(markup).toContain("12 December 2026");
    expect(markup).not.toContain("Sign out");
  });

  it("shows the finalist rank and uses the Round 2 download", () => {
    const markup = renderCard({ ...summary, tier: "finalist", rank: 12 });
    expect(markup).toContain("Finalist");
    expect(markup).toContain("Round 2 rank No. 12.");
    expect(markup).toContain('/api/certificates/download?cert=round2');
    expect(markup).not.toContain("Sign out");
  });

  it("keeps session controls outside certificate cards when both rounds are shown", () => {
    const markup = renderToStaticMarkup(<>
      <CertificateReady summary={summary} image={null} onAnnounce={() => {}} />
      <CertificateReady summary={{ ...summary, tier: undefined }} image={null} onAnnounce={() => {}} />
      <SessionFooter busy={false} onSignOut={() => {}} />
    </>);
    expect(markup.match(/>Sign out</g)).toHaveLength(1);
    expect(markup.match(/This session lasts 30 minutes/g)).toHaveLength(1);
  });
});
