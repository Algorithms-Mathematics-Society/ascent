import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import OrganizerPreview, { parseOrganizerAssets } from "@/components/certificates/OrganizerPreview";
import { portalResults } from "@/components/certificates/certificateRequest";

const asset = { id: "ascent-2026-r2-007-abcdef123456", name: "Test Person", rank: 7, tier: "finalist", kind: "certificate", filename: "certificate.png", team: "Test Team" };

describe("organizer preview client", () => {
  it("accepts organizer-only sessions without fabricating a participant certificate", () => {
    expect(portalResults({ organizer: { name: " Tilak " } })).toEqual({ certificate: null, round2: null, organizer: { name: "Tilak" } });
    expect(portalResults({ organizer: { name: " " } })).toBeNull();
    const certificate = { name: "Participant", rank: 1, verificationCode: "ABCD-EFGH", verifyUrl: "/v/ABCD-EFGH", filename: "cert.png", issuedOn: "9 December 2026" };
    expect(portalResults({ certificate, organizer: { name: " " } })?.certificate).toEqual(certificate);
  });
  it("validates private asset identifiers and rejects malformed or duplicate list entries", () => {
    expect(parseOrganizerAssets([asset])).toEqual([asset]);
    expect(parseOrganizerAssets([{ ...asset, id: "ascent-2026-card-007-abcdef123456", kind: "finalist_card" }])).toHaveLength(1);
    expect(parseOrganizerAssets([])).toEqual([]);
    for (const extra of [
      { id: "https://evil.test/file" }, { id: "../../certificate" }, { rank: 8 },
      { kind: "finalist_card" }, { tier: "unknown" }, { name: "" }, { filename: 123 },
      { id: "ascent-2026-card-007-abcdef123456", kind: "finalist_card", tier: "round2" },
    ]) expect(parseOrganizerAssets([{ ...asset, ...extra }])).toBeNull();
    expect(parseOrganizerAssets([asset, asset])).toBeNull();
    expect(parseOrganizerAssets(null)).toBeNull();
  });
  it("clearly marks organizer access and renders no speculative image or download", () => {
    const html = renderToStaticMarkup(<OrganizerPreview name="Tilak" onAccessRevoked={() => {}} />);
    expect(html).toContain("Organizer preview");
    expect(html).toContain("Private organizer access");
    expect(html).toContain("Loading preview files");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("/api/certificates/download");
    expect(html).not.toContain("Congratulations");
  });
});
