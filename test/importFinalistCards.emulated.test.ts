import { createHash } from "node:crypto";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { ROUND2_CERTIFICATE_VERIFICATIONS as records } from "../src/content/round2CertificateVerifications";
import { buildPlan } from "../scripts/import-finalist-cards";
import { fileDocument as certificateDocument } from "../scripts/import-round2-certificates";
const suite = process.env.VITEST_IMPORT_EMULATOR === "true" ? describe : describe.skip;
suite("Finalist card CLI isolated emulator", () => {
  const project = "demo-ascent-import-review";
  let app: ReturnType<typeof initializeApp>;
  let db: ReturnType<typeof getFirestore>;
  let dir: string;
  let plan: ReturnType<typeof buildPlan>;
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const run = (args: string[]) => new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/import-finalist-cards.ts", "--dir", dir, "--manifest", join(dir, "manifest.csv"), "--ranking", join(dir, "manifest.csv"), "--emails", join(dir, "emails.json"), "--provenance", join(dir, "provenance.json"), ...args], { env: { ...process.env, FIREBASE_PROJECT_ID: project, FIREBASE_CLIENT_EMAIL: "", FIREBASE_PRIVATE_KEY: "" } });
    let output = "";
    child.stdout.on("data", data => { output += data.toString(); });
    child.stderr.on("data", data => { output += data.toString(); });
    child.on("error", reject); child.on("close", code => resolve({ code, output }));
  });
  const writeProvenance = () => writeFileSync(join(dir, "provenance.json"), JSON.stringify({ assets: plan.map(entry => {
    const bytes = readFileSync(entry.path);
    return { rank: entry.rank, name: entry.name, verification_code: entry.code, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
  }) }));
  const commit = ["--commit", "--verify", "--project", project];
  const verify = ["--verify", "--project", project];
  const success = async (args: string[]) => { const result = await run(args); expect(result.code, result.output).toBe(0); };
  beforeAll(async () => {
    if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8287" || process.env.FIREBASE_PROJECT_ID !== project) throw new Error("Dedicated importer demo emulator at 127.0.0.1:8287 required.");
    dir = mkdtempSync(join(tmpdir(), "ascent-card-import-"));
    app = initializeApp({ projectId: project }, "card-import-review"); db = getFirestore(app);
    // Clear only collections used by this isolated suite, after the strict demo-host guard.
    for (const name of ["round2_certificate_recipients", "finalist_card_recipients", "certificate_file_chunks"]) await db.recursiveDelete(db.collection(name));
    const manifest = "rank,tier,name,team,verify_code\n" + records.map(r => [r.rank, r.tier, `Person ${r.rank}`, `"${r.team.replaceAll('"', '""')}"`, r.code].join(",")).join("\n");
    const emails = JSON.stringify(Object.fromEntries(records.map(r => [r.rank, `person${r.rank}@example.test`])));
    writeFileSync(join(dir, "manifest.csv"), manifest); writeFileSync(join(dir, "emails.json"), emails);
    plan = buildPlan(manifest, emails, dir, manifest);
    for (const entry of plan) {
      const bytes = entry.rank === 1 ? Buffer.alloc(3_671_990) : Buffer.from(png); png.copy(bytes);
      writeFileSync(entry.path, bytes);
    }
    writeProvenance();
  }, 30_000);
  afterAll(async () => { if (app) await deleteApp(app); if (dir) rmSync(dir, { recursive: true, force: true }); });
  it("requires matching certificates and preserves them across multi-chunk card reruns and repairs", async () => {
    const cards = db.collection("finalist_card_recipients");
    const certs = db.collection("round2_certificate_recipients");
    const chunks = db.collection("certificate_file_chunks");
    const original = readFileSync(plan[0].path);
    writeFileSync(plan[0].path, readFileSync(plan[1].path));
    const swapped = await run(commit);
    expect(swapped.code).not.toBe(0); expect(swapped.output).toContain("Provenance mismatch");
    expect((await cards.get()).empty).toBe(true); expect((await chunks.get()).empty).toBe(true);
    writeFileSync(plan[0].path, original);
    const missingProvenance = await run([...commit, "--provenance", join(dir, "missing.json")]);
    expect(missingProvenance.code).not.toBe(0);
    expect((await cards.get()).empty).toBe(true); expect((await chunks.get()).empty).toBe(true);
    const absent = await run(commit); expect(absent.code).not.toBe(0); expect(absent.output).toContain("matching Round 2 finalist");
    expect((await cards.get()).empty).toBe(true); expect((await chunks.get()).empty).toBe(true);
    const certData = plan.map(entry => certificateDocument(entry, png));
    const batch = db.batch();
    plan.forEach((entry, index) => {
      batch.set(certs.doc(entry.hash), certData[index]);
      batch.set(chunks.doc(`${certData[index].file_id}_0`), { file_id: certData[index].file_id, index: 0, data: png });
    });
    await batch.commit();
    await certs.doc(plan[0].hash).update({ name: "Wrong person" });
    const mismatch = await run(commit); expect(mismatch.code).not.toBe(0); expect((await cards.get()).empty).toBe(true);
    await certs.doc(plan[0].hash).set(certData[0]);
    await success(commit); await success(commit);
    expect((await cards.get()).size).toBe(30);
    const first = (await cards.doc(plan[0].hash).get()).data()!;
    expect(first.chunk_count).toBe(4); expect(first.file_bytes).toBe(3_671_990);
    const lastChunk = chunks.doc(`${first.file_id}_3`);
    await lastChunk.delete(); expect((await run(verify)).code).not.toBe(0); await success(commit);
    await lastChunk.update({ data: Buffer.from("corrupt") }); expect((await run(verify)).code).not.toBe(0); await success(commit);
    // A reviewed replacement may publish a new hash, but old downloads/imports
    // can still reference the previous version: do not delete its chunks.
    const replacement = Buffer.from(original); replacement[png.length] = 1;
    writeFileSync(plan[0].path, replacement); writeProvenance();
    await success(commit);
    expect((await cards.doc(plan[0].hash).get()).get("file_id")).not.toBe(first.file_id);
    expect((await lastChunk.get()).exists).toBe(true);
    expect((await chunks.doc(`${first.file_id}_0`).get()).exists).toBe(true);
    await cards.doc("stale-card").set(first);
    await cards.doc("future-card").set({ ...first, edition: "ascent-2027" });
    await cards.doc("other-asset").set({ ...first, asset_type: "other" });
    expect((await run(verify)).code).not.toBe(0); await success(commit);
    expect((await cards.doc("stale-card").get()).exists).toBe(false);
    expect((await cards.doc("future-card").get()).exists).toBe(true);
    expect((await cards.doc("other-asset").get()).exists).toBe(true);
    for (const [index, entry] of plan.entries()) {
      expect((await certs.doc(entry.hash).get()).data()).toEqual(certData[index]);
      const source = (await chunks.doc(`${certData[index].file_id}_0`).get()).data()!;
      expect(Buffer.from(source.data)).toEqual(png);
    }
    const guard = await run(["--verify"]); expect(guard.code).not.toBe(0); expect(guard.output).toContain("--project");
  }, 180_000);
});
