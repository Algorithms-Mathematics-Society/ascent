import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assertProvenance, assertFinalistIdentity, assertProject, buildPlan, fileDocument, parseArgs, staleCardIds } from "../scripts/import-finalist-cards";
import { ROUND2_CERTIFICATE_VERIFICATIONS as records } from "../src/content/round2CertificateVerifications";
const manifest = "rank,tier,name,team,verify_code\n" + records.map(r => [r.rank, r.tier, `Person ${r.rank}`, `"${r.team.replaceAll('"', '""')}"`, r.code].join(",")).join("\n");
const emails = JSON.stringify(Object.fromEntries(records.map(r => [r.rank, `person${r.rank}@example.test`])));
const plan = () => buildPlan(manifest, emails, "/tmp", manifest);
const png = Buffer.from("89504e470d0a1a0a", "hex");
describe("Finalist card import guards", () => {
  it("defaults to dry-run, uses only finalists, and requires explicit matching project", () => {
    expect(parseArgs([])).toMatchObject({ commit: false, tier: "finalist", dir: "finals-email/finalist-cards/png" });
    expect(plan()).toHaveLength(30);
    expect(() => parseArgs(["--tier", "all"])).toThrow(/finalist/);
    expect(() => assertProject(undefined, undefined)).toThrow(/--project/);
    expect(() => assertProject(undefined, "demo")).toThrow(/--project/);
    expect(() => assertProject("other", "demo")).toThrow(/--project/);
    expect(() => assertProject("demo", "demo")).not.toThrow();
  });
  it("binds source identity before rank-keyed email ownership", () => {
    expect(() => buildPlan(manifest.replace("Person 1,", "Wrong person,"), emails, "/tmp", manifest)).toThrow(/Identity mismatch/);
    const duplicate = JSON.parse(emails); duplicate[2] = duplicate[1];
    expect(() => buildPlan(manifest, JSON.stringify(duplicate), "/tmp", manifest)).toThrow(/Duplicate email/);
  });
  it("requires current matching finalist certificate fields", () => {
    const entry = plan()[0];
    const certificate = { edition: "ascent-2026", round: 2, tier: "finalist", rank: entry.rank, name: entry.name, team: entry.team, verification_code: entry.code };
    expect(() => assertFinalistIdentity(entry, certificate)).not.toThrow();
    expect(() => assertFinalistIdentity(entry, undefined)).toThrow(/required/);
    for (const field of Object.keys(certificate)) expect(() => assertFinalistIdentity(entry, { ...certificate, [field]: "changed" })).toThrow(/required/);
  });
  it("namespaces content-addressed card chunks away from certificates and validates payloads", () => {
    const entry = plan()[0];
    expect(fileDocument(entry, png)).toMatchObject({ asset_type: "finalist_card", tier: "finalist", round: 2, chunk_count: 1, content_type: "image/png" });
    expect(fileDocument(entry, png).file_id).toMatch(/^ascent-2026-card-001-[a-f0-9]{12}$/);
    expect(() => fileDocument(entry, Buffer.from("bad"))).toThrow(/PNG/);
    expect(() => fileDocument(entry, Buffer.alloc(4 * 1024 * 1024 + 1))).toThrow(/PNG/);
    expect(() => fileDocument({ ...entry, tier: "round2" }, png)).toThrow(/finalist/);
    const large = Buffer.alloc(3_671_990); png.copy(large);
    expect(fileDocument(entry, large).chunk_count).toBe(4);
  });
  it("limits stale cleanup to card recipients in this edition and round", () => {
    const data = { edition: "ascent-2026", round: 2, tier: "finalist", asset_type: "finalist_card" };
    const existing = [{ id: "keep", data }, { id: "stale", data }, { id: "certificate", data: { ...data, asset_type: undefined } }, { id: "future", data: { ...data, edition: "ascent-2027" } }, { id: "r1", data: { ...data, round: 1 } }, { id: "participant", data: { ...data, tier: "round2" } }];
    expect(staleCardIds(existing, new Set(["keep"]))).toEqual(["stale"]);
  });
});


describe("Reviewed finalist card provenance", () => {
  const entries = () => plan().map(entry => ({ ...entry, bytes: Buffer.concat([png, Buffer.from(String(entry.rank))]) }));
  const source = (rows: ReturnType<typeof entries>) => ({ assets: rows.map(entry => ({ rank: entry.rank, name: entry.name, verification_code: entry.code, bytes: entry.bytes.length, sha256: createHash("sha256").update(entry.bytes).digest("hex") })) });
  it("requires explicit valid provenance options and accepts all reviewed assets", () => {
    expect(parseArgs([]).provenance).toBe("finals-email/finalist-cards/provenance.json");
    expect(parseArgs(["--provenance", "/tmp/reviewed.json"]).provenance).toBe("/tmp/reviewed.json");
    expect(() => parseArgs(["--provenance"])).toThrow(/needs a value/);
    const rows = entries();
    expect(() => assertProvenance(JSON.stringify(source(rows)), rows)).not.toThrow();
  });
  it("rejects swapped, truncated, missing, duplicate, or identity-mismatched inputs", () => {
    const rows = entries(); const reviewed = source(rows);
    expect(() => assertProvenance(JSON.stringify(reviewed), rows.map((row, i) => ({ ...row, bytes: i === 0 ? rows[1].bytes : row.bytes })))).toThrow(/Provenance mismatch/);
    expect(() => assertProvenance(JSON.stringify(reviewed), rows.map((row, i) => ({ ...row, bytes: i === 0 ? png : row.bytes })))).toThrow(/Provenance mismatch/);
    expect(() => assertProvenance(JSON.stringify({ assets: reviewed.assets.slice(1) }), rows)).toThrow(/exactly 30/);
    for (const change of [{ rank: 2 }, { name: "Wrong" }, { verification_code: "WRONG" }, { sha256: "wrong" }, { bytes: 1 }]) {
      const assets = reviewed.assets.map((row, i) => i === 0 ? { ...row, ...change } : row);
      expect(() => assertProvenance(JSON.stringify({ assets }), rows)).toThrow(/Provenance mismatch/);
    }
    expect(() => assertProvenance("{}", rows)).toThrow(/exactly 30/);
  });
});
