import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Round2Result from "@/components/certificates/Round2Result";
import { portalResults, type Round2Summary } from "@/components/certificates/certificateRequest";

const base: Round2Summary = {
  rank: 12, total: 97, team: "Team Lambda", part: 2, outcome: "accepted",
  checksPassed: 19, checksTotal: 19, score: 1031.391, standing: "finalist",
};
const certificate = {
  name: "A", rank: 7, verificationCode: "5JHT-G97D", verifyUrl: "https://x/v/5JHT-G97D",
  filename: "a.png", issuedOn: "11 November 2026" as const,
};
const text = (summary: Round2Summary) =>
  renderToStaticMarkup(<Round2Result summary={summary} />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("Round2Result", () => {
  it("shows rank, standing and facts for a finalist", () => {
    const markup = text(base);
    expect(markup).toContain("Ascent ’26 · Round 2");
    expect(markup).toContain("# 12 of 97 in the individual ranking");
    expect(markup).toContain("Selected for the Finals · Sunday 20 December 2026, Lecture Hall 3, IIT Bombay. Details are in your email.");
    for (const fact of ["Team Lambda", "Part 2", "Accepted", "19 of 19", "1031.39"]) expect(markup).toContain(fact);
    expect(markup).not.toContain(String.fromCharCode(0x2014));
  });
  it("shows the reserve line, nothing extra for participants, and the outcome labels", () => {
    expect(text({ ...base, rank: 35, standing: "reserve" })).toContain(
      "On the Finals reserve list. If a place opens, it is offered in ranking order.",
    );
    const participant = text({ ...base, rank: 60, standing: "participant", outcome: "tried", checksPassed: null, checksTotal: null, score: -10, name: "Solo Name" });
    expect(participant).not.toContain("Finals");
    expect(participant).toContain("Not graded");
    expect(participant).toContain("Not recorded");
    expect(participant).toContain("-10.00");
    expect(participant).toContain("Solo Name");
    expect(text({ ...base, outcome: "partial" })).toContain("Partial");
    expect(text({ ...base, outcome: "no_submission" })).toContain("No submission");
  });
});

describe("portalResults guard", () => {
  it("accepts either record or both, and nothing malformed", () => {
    expect(portalResults({ certificate: null, round2: base })).toEqual({ certificate: null, round2: base });
    expect(portalResults({ certificate, round2: null })).toEqual({ certificate, round2: null });
    expect(portalResults({ certificate })).toEqual({ certificate, round2: null });
    expect(portalResults({ certificate, round2: base })).toEqual({ certificate, round2: base });
    expect(portalResults({ certificate: null, round2: null })).toBeNull();
    expect(portalResults({ round2: { ...base, outcome: "won" } as unknown as Round2Summary })).toBeNull();
    expect(portalResults({ round2: { ...base, checksTotal: null } })).toBeNull();
  });
});


describe("Round 2 certificate-only response", () => {
  it("accepts a valid certificate even if both result and Round 1 certificate are absent", () => {
    const round2Certificate = { ...certificate, tier: "round2" as const, team: "Test Team" };
    expect(portalResults({ certificate: null, round2: null, round2Certificate })).toEqual({ certificate: null, round2: null, round2Certificate });
    expect(portalResults({ round2Certificate: { ...certificate, tier: undefined } })).toBeNull();
  });
});
