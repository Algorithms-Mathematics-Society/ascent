import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { ROUND2_CERTIFICATE_VERIFICATIONS as records } from "../src/content/round2CertificateVerifications";
import { emailHash } from "../scripts/import-certificates";
const suite = process.env.VITEST_IMPORT_EMULATOR === "true" ? describe : describe.skip;
suite("private preview importer isolated emulator", () => {
  const project = "demo-ascent-import-review";
  let app: ReturnType<typeof initializeApp>; let db: ReturnType<typeof getFirestore>; let dir: string;
  const email = "preview-owner@example.test";
  const run = (args: string[]) => new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/import-certificate-previews.ts", "--dir", join(dir, "certs"), "--cards-dir", join(dir, "cards"), "--manifest", join(dir, "manifest.csv"), "--ranking", join(dir, "manifest.csv"), "--emails", join(dir, "emails.json"), "--provenance", join(dir, "provenance.json"), ...args], { env: { ...process.env, FIREBASE_PROJECT_ID: project, FIREBASE_CLIENT_EMAIL: "", FIREBASE_PRIVATE_KEY: "" } });
    let output = ""; child.stdout.on("data", value => { output += value; }); child.stderr.on("data", value => { output += value; });
    child.on("error", reject); child.on("close", code => resolve({ code, output }));
  });
  const success = async (args: string[]) => { const result = await run(args); expect(result.code, result.output).toBe(0); };
  beforeAll(async () => {
    if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8287" || process.env.FIREBASE_PROJECT_ID !== project) throw new Error("Dedicated importer demo emulator required.");
    app = initializeApp({ projectId: project }, "preview-import-review"); db = getFirestore(app);
    for (const name of ["certificate_preview_assets", "certificate_organizers"]) await db.recursiveDelete(db.collection(name));
    dir = mkdtempSync(join(tmpdir(), "preview-import-")); mkdirSync(join(dir, "certs")); mkdirSync(join(dir, "cards"));
    const manifest = "rank,tier,name,team,verify_code\n" + records.map(r => [r.rank, r.tier, `Preview Person ${r.rank}`, `"${r.team}"`, r.code].join(",")).join("\n");
    writeFileSync(join(dir, "manifest.csv"), manifest); writeFileSync(join(dir, "emails.json"), JSON.stringify(Object.fromEntries(records.map(r => [r.rank, `preview${r.rank}@example.test`]))));
    const assets = [];
    for (const record of records) {
      const name = `Preview Person ${record.rank}`; const filename = `${String(record.rank).padStart(3, "0")} · ${name}.png`;
      const bytes = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from(`preview-${record.rank}`)]);
      writeFileSync(join(dir, "certs", filename), bytes);
      if (record.tier === "finalist") { writeFileSync(join(dir, "cards", filename), bytes); assets.push({ rank: record.rank, name, verification_code: record.code, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }); }
    }
    writeFileSync(join(dir, "provenance.json"), JSON.stringify({ assets }));
  });
  afterAll(async () => { if (app) await deleteApp(app); if (dir) rmSync(dir, { recursive: true, force: true }); });
  it("publishes every private asset and organizer access without participant mutations or shared chunk cleanup", async () => {
    const participants = ["certificate_recipients", "round2_certificate_recipients", "round2_results", "finalist_card_recipients"];
    const snapshot = async () => Promise.all(participants.map(async name => (await db.collection(name).get()).docs.map(doc => ({ id: doc.id, data: doc.data() }))));
    const before = await snapshot();
    const role = db.collection("certificate_organizers").doc(emailHash(email));
    const organizer = ["--organizer-email", email, "--organizer-name", "Preview Owner"];
    await success(["--dry-run", ...organizer]); expect((await role.get()).exists).toBe(false);
    expect((await run(["--commit"])).code).not.toBe(0);
    const previews = db.collection("certificate_preview_assets"); const chunks = db.collection("certificate_file_chunks");
    await previews.doc("stale").set({ edition: "ascent-2026", round: 2, asset_type: "certificate" });
    await previews.doc("future").set({ edition: "ascent-2027", round: 2, asset_type: "certificate" });
    await chunks.doc("preview-keep-sentinel").set({ file_id: "old-shared-asset", data: Buffer.from("keep") });
    const args = ["--commit", "--verify", "--project", project, ...organizer];
    await success(args); await success(args);
    // Every certificate, the 30 finalist cards, and the untouched future-edition doc.
    expect((await previews.get()).size).toBe(records.length + 30 + 1);
    expect((await previews.doc("stale").get()).exists).toBe(false); expect((await previews.doc("future").get()).exists).toBe(true);
    expect((await role.get()).data()).toEqual({ enabled: true, name: "Preview Owner" });
    expect((await chunks.doc("preview-keep-sentinel").get()).exists).toBe(true);
    expect(await snapshot()).toEqual(before);
    const one = (await previews.where("edition", "==", "ascent-2026").limit(1).get()).docs[0];
    await chunks.doc(`${one.id}_0`).delete();
    expect((await run(["--verify", "--project", project])).code).not.toBe(0);
    await success(args);
    expect(await snapshot()).toEqual(before);
  }, 180_000);
});
