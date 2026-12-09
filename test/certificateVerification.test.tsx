import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ALL_CERTIFICATE_VERIFICATIONS, CERTIFICATE_VERIFICATIONS, findCertificateVerification,
  getVerificationContext, normalizeVerificationCode } from "@/content/certificateVerifications";
import { ROUND2_CERTIFICATE_VERIFICATIONS } from "@/content/round2CertificateVerifications";
import { ROUND_ONE_SELECTION_COUNT } from "@/lib/results";
import { generateStaticParams } from "@/app/verify/[code]/page";
import CertificateVerificationExperience from "@/components/verification/CertificateVerification";

vi.mock("@/components/layout/Navbar", () => ({ default: () => null }));
vi.mock("@/components/layout/Footer", () => ({ default: () => null }));

const textOf = (code: string) =>
  renderToStaticMarkup(<CertificateVerificationExperience code={code} />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("certificate verification records", () => {
  it("covers all 133 selected ranks exactly once", () => {
    const published = CERTIFICATE_VERIFICATIONS.filter((entry) => !entry.additional);
    expect(published.map((entry) => entry.rank)).toEqual(Array.from({ length: ROUND_ONE_SELECTION_COUNT }, (_, index) => index + 1));
    expect(new Set(CERTIFICATE_VERIFICATIONS.map((entry) => entry.code)).size).toBe(CERTIFICATE_VERIFICATIONS.length);
  });

  it("verifies additional qualifiers without claiming a top-133 percentile", () => {
    expect(findCertificateVerification("prn3kaxy")).toEqual({ rank: 135, code: "PRN3-KAXY", additional: true });
    expect(CERTIFICATE_VERIFICATIONS.filter((entry) => entry.additional).every((entry) => entry.rank > ROUND_ONE_SELECTION_COUNT)).toBe(true);
    expect(getVerificationContext(135)).toEqual({ topPercent: null, distinction: "Round 2 qualifier" });
  });

  it("matches codes case-insensitively with or without the hyphen", () => {
    expect(normalizeVerificationCode(" 5jhtg97d ")).toBe("5JHT-G97D");
    expect(findCertificateVerification("5jht-g97d")).toEqual({ rank: 1, code: "5JHT-G97D" });
    expect(findCertificateVerification("g4qem8bh")).toEqual({ rank: 133, code: "G4QE-M8BH" });
  });

  it("fails closed for unknown or malformed codes", () => {
    expect(findCertificateVerification("XXXX-XXXX")).toBeNull();
    expect(findCertificateVerification("5JHT-G97")).toBeNull();
  });

  it("describes rank only within the selected cohort", () => {
    expect(getVerificationContext(1)).toEqual({ topPercent: 1, distinction: "Top 10 published rank" });
    expect(getVerificationContext(25)).toEqual({ topPercent: 19, distinction: "Top 25 published rank" });
    expect(getVerificationContext(133)).toEqual({ topPercent: 100, distinction: "Round 2 qualifier" });
  });
});

describe("Round 2 certificate verification records", () => {
  it("covers 84 contiguous ranks with tier and team only, codes unique across rounds", () => {
    expect(ROUND2_CERTIFICATE_VERIFICATIONS.map((entry) => entry.rank)).toEqual(Array.from({ length: 84 }, (_, index) => index + 1));
    for (const entry of ROUND2_CERTIFICATE_VERIFICATIONS) {
      expect(Object.keys(entry).sort()).toEqual(["code", "rank", "team", "tier"]);
      expect(entry.tier).toBe(entry.rank <= 30 ? "finalist" : "round2");
      expect(entry.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      expect(findCertificateVerification(entry.code.replace("-", "").toLowerCase())).toEqual(entry);
    }
    const codes = ALL_CERTIFICATE_VERIFICATIONS.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toHaveLength(CERTIFICATE_VERIFICATIONS.length + 84);
  });

  it("generates a static page for every code from both rounds", () => {
    expect(generateStaticParams().map(({ code }) => code)).toEqual(ALL_CERTIFICATE_VERIFICATIONS.map((entry) => entry.code));
  });

  it("renders finalist and Round 2 certificates, showing a rank only for finalists", () => {
    const finalist = ROUND2_CERTIFICATE_VERIFICATIONS.find((entry) => entry.tier === "finalist")!;
    const finalistText = textOf(finalist.code);
    for (const line of ["Ascent ’26 · Finalist", "Certificate of Distinction", `Round 2 rank No. ${finalist.rank}`, "Selected for the Finals", finalist.team])
      expect(finalistText).toContain(line);

    const participant = ROUND2_CERTIFICATE_VERIFICATIONS.find((entry) => entry.tier === "round2")!;
    const participantText = textOf(participant.code);
    for (const line of ["Ascent ’26 · Round 2", "Certificate of Achievement", "Competed in Round 2", participant.team])
      expect(participantText).toContain(line);
    expect(participantText).not.toContain("rank No.");
    expect(participantText).not.toContain("Finalist");
    expect(participantText).not.toContain(String.fromCharCode(0x2014));

    // Round 1 records are unchanged.
    expect(textOf("5JHT-G97D")).toContain("published Round 1 rank");
  });
});
