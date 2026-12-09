import { describe, expect, it } from "vitest";
import { buildPlan, fileDocument, parseArgs, staleRecipientIds } from "../scripts/import-round2-certificates";
import { ROUND2_CERTIFICATE_VERIFICATIONS as records } from "../src/content/round2CertificateVerifications";
import { ALL_CERTIFICATE_VERIFICATIONS, findCertificateVerification } from "../src/content/certificateVerifications";
const manifest = "rank,tier,name,team,verify_code\n" + records.map(r => [r.rank, r.tier, `Person ${r.rank}`, `"${r.team.replaceAll('"', '""')}"`, r.code].join(",")).join("\n");
const emails = JSON.stringify(Object.fromEntries(records.map(r => [r.rank, `person${r.rank}@example.test`])));
describe("Round 2 certificate imports", () => {
  it("detects stale selected-tier recipients while preserving excluded tiers and editions", () => {
    const doc = (id: string, tier: string, edition = "ascent-2026", round = 2) => ({ id, tier, edition, round });
    const existing = [doc("keep", "round2"), doc("old-address", "round2"), doc("finalist", "finalist"), doc("other-year", "round2", "ascent-2027"), doc("other-round", "round2", "ascent-2026", 1)];
    expect(staleRecipientIds(existing, new Set(["keep"]), "round2")).toEqual(["old-address"]);
    expect(staleRecipientIds(existing, new Set(["keep"]), "finalist")).toEqual(["finalist"]);
    expect(staleRecipientIds(existing, new Set(["keep"]), "all")).toEqual(["old-address", "finalist"]);
    expect(staleRecipientIds(existing, new Set(["keep", "old-address"]), "round2")).toEqual([]);
  });
  it("defaults to dry run and withholds finalists", () => {
    expect(parseArgs([])).toMatchObject({ commit: false, tier: "all", emails: "finals-email/round2-emails-final.json", ranking: "finals-email/round2-final-ranking.csv" });
    expect(buildPlan(manifest, emails, "round2", "/tmp", manifest)).toHaveLength(54);
    expect(buildPlan(manifest, emails, "finalist", "/tmp", manifest)).toHaveLength(30);
    expect(buildPlan(manifest, emails, "all", "/tmp", manifest)).toHaveLength(84);
    expect(() => parseArgs(["--tier", "oops"])).toThrow();
  });
  it("rejects changed identities against the ranking that owns the email map", () => {
    const swapped = manifest.replace("Person 1,", "Person swapped,");
    expect(() => buildPlan(swapped, emails, "all", "/tmp", manifest)).toThrow(/Identity mismatch at rank 1/);
    expect(() => buildPlan(manifest, emails, "all", "/tmp", "rank,name,team\n")).toThrow(/Identity mismatch/);
    expect(parseArgs(["--ranking", "updated.csv"]).ranking).toBe("updated.csv");
  });
  it("rejects incomplete manifests, unknown codes and duplicate emails", () => {
    expect(() => buildPlan(manifest.split("\n").slice(0, -1).join("\n"), emails, "all", "/tmp", manifest)).toThrow();
    expect(() => buildPlan(manifest.replace(records[0].code, "XXXX-XXXX"), emails, "all", "/tmp", manifest)).toThrow();
    const duplicate = JSON.parse(emails); duplicate[2] = duplicate[1];
    expect(() => buildPlan(manifest, JSON.stringify(duplicate), "all", "/tmp", manifest)).toThrow();
  });
  it("uses content-addressed files and rejects oversized or non-PNG files", () => {
    const entry = buildPlan(manifest, emails, "all", "/tmp", manifest)[0];
    const bytes = Buffer.from("89504e470d0a1a0a", "hex");
    expect(fileDocument(entry, bytes).file_id).toMatch(/^ascent-2026-r2-001-[a-f0-9]{12}$/);
    expect(() => fileDocument(entry, Buffer.from("bad"))).toThrow();
    expect(() => fileDocument(entry, Buffer.alloc(5_000_000))).toThrow();
  });
  it("publishes unique verification records without names or institutions", () => {
    expect(new Set(ALL_CERTIFICATE_VERIFICATIONS.map(r => r.code)).size).toBe(218);
    for (const record of records) {
      expect(findCertificateVerification(record.code.toLowerCase())).toEqual(record);
      expect(Object.keys(record).sort()).toEqual(["code", "rank", "team", "tier"]);
    }
  });
});
