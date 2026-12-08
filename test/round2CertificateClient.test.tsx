import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import CertificateReady from "@/components/certificates/CertificateReady";
import { SessionFooter } from "@/components/certificates/Round2Result";
import { isCertificateSummary, portalResults, type CertificateSummary } from "@/components/certificates/certificateRequest";

const summary: CertificateSummary = {
  name: "Test Participant", rank: 43, tier: "round2", verificationCode: "ABCD-EFGH",
  verifyUrl: "https://ascent.amshq.in/v/ABCD-EFGH", filename: "round2.png", issuedOn: "9 December 2026",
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
    expect(markup).toContain("9 December 2026");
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


describe("optional finalist card", () => {
  it("renders a separate direct download only for valid finalist metadata", () => {
    const finalist = { ...summary, tier: "finalist" as const, finalistCard: { filename: "finalist.png" } };
    expect(isCertificateSummary(finalist)).toBe(true);
    const markup = renderCard(finalist);
    expect(markup).toContain('href="/api/certificates/download?cert=finalist-card&amp;expected=ABCD-EFGH"');
    expect(markup).not.toContain('download="finalist.png"');
    expect(markup).toContain("Download finalist card (PNG)");
    expect(markup).toContain("Download certificate (PNG)");
    expect(renderCard({ ...summary, tier: "finalist" })).not.toContain("Download finalist card");
  });

  it("keeps certificates available while stripping malformed or nonfinalist card metadata", () => {
    for (const extra of [
      { tier: "round2", finalistCard: { filename: "card.png" } },
      { tier: undefined, finalistCard: { filename: "card.png" } },
      { tier: "finalist", finalistCard: null },
      { tier: "finalist", finalistCard: {} },
      { tier: "finalist", finalistCard: { filename: 5 } },
      { tier: "finalist", finalistCard: { filename: "  " } },
    ]) {
      const malformed = { ...summary, ...extra } as unknown as CertificateSummary;
      expect(isCertificateSummary(malformed)).toBe(true);
      const restored = portalResults({ certificate: malformed });
      expect(restored?.certificate).toMatchObject({ name: summary.name, filename: summary.filename });
      expect(restored?.certificate).not.toHaveProperty("finalistCard");
      if (extra.tier) {
        const round2Only = portalResults({ round2Certificate: malformed });
        expect(round2Only?.round2Certificate).toMatchObject({ filename: summary.filename });
        expect(round2Only?.round2Certificate).not.toHaveProperty("finalistCard");
      }
      expect(renderCard(malformed)).not.toContain("Download finalist card");
    }
  });
});
