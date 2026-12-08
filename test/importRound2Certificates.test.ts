import { describe, expect, it } from "vitest";
import { buildPlan, fileDocument, parseArgs } from "../scripts/import-round2-certificates";
import { ROUND2_CERTIFICATE_VERIFICATIONS as records } from "../src/content/round2CertificateVerifications";
import { ALL_CERTIFICATE_VERIFICATIONS, findCertificateVerification } from "../src/content/certificateVerifications";
const manifest = "rank,tier,name,team,verify_code\n" + records.map(r => [r.rank, r.tier, `Person ${r.rank}`, `"${r.team.replaceAll('"', '""')}"`, r.code].join(",")).join("\n");
const emails = JSON.stringify(Object.fromEntries(records.map(r => [r.rank, `person${r.rank}@example.test`])));
describe("Round 2 certificate imports", () => {
  it("defaults to dry run and withholds finalists", () => {
    expect(parseArgs([])).toMatchObject({ commit: false, tier: "round2" });
    expect(buildPlan(manifest, emails, "round2", "/tmp")).toHaveLength(60);
    expect(buildPlan(manifest, emails, "finalist", "/tmp")).toHaveLength(30);
    expect(buildPlan(manifest, emails, "all", "/tmp")).toHaveLength(90);
    expect(() => parseArgs(["--tier", "oops"])).toThrow();
  });
  it("rejects incomplete manifests, unknown codes and duplicate emails", () => {
    expect(() => buildPlan(manifest.split("\n").slice(0, -1).join("\n"), emails, "all", "/tmp")).toThrow();
    expect(() => buildPlan(manifest.replace(records[0].code, "XXXX-XXXX"), emails, "all", "/tmp")).toThrow();
    const duplicate = JSON.parse(emails); duplicate[2] = duplicate[1];
    expect(() => buildPlan(manifest, JSON.stringify(duplicate), "all", "/tmp")).toThrow();
  });
  it("uses content-addressed files and rejects oversized or non-PNG files", () => {
    const entry = buildPlan(manifest, emails, "all", "/tmp")[0];
    const bytes = Buffer.from("89504e470d0a1a0a", "hex");
    expect(fileDocument(entry, bytes).file_id).toMatch(/^ascent-2026-r2-001-[a-f0-9]{12}$/);
    expect(() => fileDocument(entry, Buffer.from("bad"))).toThrow();
    expect(() => fileDocument(entry, Buffer.alloc(5_000_000))).toThrow();
  });
  it("publishes unique verification records without names or institutions", () => {
    expect(new Set(ALL_CERTIFICATE_VERIFICATIONS.map(r => r.code)).size).toBe(224);
    for (const record of records) {
      expect(findCertificateVerification(record.code.toLowerCase())).toEqual(record);
      expect(Object.keys(record).sort()).toEqual(["code", "rank", "team", "tier"]);
    }
  });
});
