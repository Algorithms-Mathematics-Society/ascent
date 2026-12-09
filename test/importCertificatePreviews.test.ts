import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { parseArgs, previewPlan, stalePreviewIds } from "../scripts/import-certificate-previews";
import { ROUND2_CERTIFICATE_VERIFICATIONS as records } from "../src/content/round2CertificateVerifications";
const dir = mkdtempSync(join(tmpdir(), "preview-plan-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
function fixture() {
  mkdirSync(join(dir, "certs"), { recursive: true }); mkdirSync(join(dir, "cards"), { recursive: true });
  const manifest = "rank,tier,name,team,verify_code\n" + records.map(r => [r.rank, r.tier, `Person ${r.rank}`, `"${r.team}"`, r.code].join(",")).join("\n");
  writeFileSync(join(dir, "manifest.csv"), manifest);
  writeFileSync(join(dir, "emails.json"), JSON.stringify(Object.fromEntries(records.map(r => [r.rank, `p${r.rank}@example.test`]))));
  const assets = [];
  for (const record of records) {
    const bytes = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from(String(record.rank))]);
    const name = `Person ${record.rank}`; const filename = `${String(record.rank).padStart(3, "0")} · ${name}.png`;
    writeFileSync(join(dir, "certs", filename), bytes);
    if (record.tier === "finalist") {
      writeFileSync(join(dir, "cards", filename), bytes);
      assets.push({ rank: record.rank, name, verification_code: record.code, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
  }
  writeFileSync(join(dir, "provenance.json"), JSON.stringify({ assets }));
  return parseArgs(["--dir", join(dir, "certs"), "--cards-dir", join(dir, "cards"), "--manifest", join(dir, "manifest.csv"), "--ranking", join(dir, "manifest.csv"), "--emails", join(dir, "emails.json"), "--provenance", join(dir, "provenance.json")]);
}
describe("private certificate preview import", () => {
  it("defaults to dry run with no organizer grant and validates explicit organizer details", () => {
    expect(parseArgs([])).toMatchObject({ commit: false, tier: "all", organizerEmail: "", organizerName: "" });
    expect(parseArgs(["--organizer-email", "OWNER@example.test", "--organizer-name", " Owner "])).toMatchObject({ organizerEmail: "owner@example.test", organizerName: "Owner" });
    for (const args of [["--organizer-email", "invalid", "--organizer-name", "Owner"], ["--organizer-email", "owner@example.test"], ["--organizer-name", "Owner"], ["--cards-dir"], ["--tier", "finalist"]]) expect(() => parseArgs(args)).toThrow();
  });
  it("plans every certificate and 30 provenance-bound cards under distinct content IDs", () => {
    const plan = previewPlan(fixture());
    expect(plan).toHaveLength(records.length + 30);
    expect(new Set(plan.map(row => row.doc.file_id)).size).toBe(records.length + 30);
    expect(plan.filter(row => row.doc.asset_type === "certificate")).toHaveLength(records.length);
    expect(plan.filter(row => row.doc.asset_type === "finalist_card")).toHaveLength(30);
    expect(plan.every(row => row.doc.preview_active)).toBe(true);
    expect(plan.every(row => !("email" in row.doc) && !("hash" in row.doc))).toBe(true);
  });
  it("fails closed on missing provenance or swapped card payload", () => {
    const options = fixture();
    expect(() => previewPlan({ ...options, provenance: join(dir, "missing.json") })).toThrow();
    writeFileSync(join(dir, "cards", "001 · Person 1.png"), readFileSync(join(dir, "cards", "002 · Person 2.png")));
    expect(() => previewPlan(options)).toThrow(/Provenance mismatch/);
  });
  it("cleans only current edition preview asset metadata", () => {
    const data = { edition: "ascent-2026", round: 2, asset_type: "certificate" };
    expect(stalePreviewIds([{ id: "keep", data }, { id: "old", data }, { id: "future", data: { ...data, edition: "ascent-2027" } }, { id: "other", data: { ...data, asset_type: "other" } }], new Set(["keep"]))).toEqual(["old"]);
  });
});
