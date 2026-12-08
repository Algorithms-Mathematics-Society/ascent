import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { emailHash } from "../scripts/import-certificates";
import { ROUND_ONE_SELECTION_COUNT } from "../src/lib/results";

const suite = process.env.VITEST_IMPORT_EMULATOR === "true" ? describe : describe.skip;
suite("Round 1 import overlapping download safety", () => {
  const project = "demo-ascent-import-review";
  let dir: string;
  let app: ReturnType<typeof initializeApp>;
  let db: ReturnType<typeof getFirestore>;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=", "base64");
  beforeAll(async () => {
    if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8287" || process.env.FIREBASE_PROJECT_ID !== project) throw new Error("Requires dedicated demo importer emulator.");
    app = initializeApp({ projectId: project }, "round1-retention-review");
    db = getFirestore(app);
    await db.recursiveDelete(db.collection("certificate_recipients"));
    dir = mkdtempSync(join(tmpdir(), "ascent-r1-retention-"));
    const ranks = Array.from({ length: ROUND_ONE_SELECTION_COUNT }, (_, i) => i + 1);
    writeFileSync(join(dir, "qualifiers.csv"), "rank,full_name,email\n" + ranks.map(rank => `${rank},Person ${rank},${rank === 1 ? "person1@example.test" : ""}`).join("\n"));
    writeFileSync(join(dir, "standings.csv"), "rank,name\n" + ranks.map(rank => `${rank},Person ${rank}`).join("\n"));
    ranks.forEach(rank => writeFileSync(join(dir, `${String(rank).padStart(3, "0")} · Person ${rank}.png`), png));
  });
  afterAll(async () => {
    if (app) await deleteApp(app);
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  const run = () => new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/import-certificates.ts", "--dir", dir, "--csv", join(dir, "qualifiers.csv"), "--standings", join(dir, "standings.csv"), "--commit", "--verify", "--project", project], { env: { ...process.env, FIREBASE_PROJECT_ID: project, FIREBASE_CLIENT_EMAIL: "", FIREBASE_PRIVATE_KEY: "" } });
    let output = "";
    child.stdout.on("data", chunk => { output += chunk.toString(); });
    child.stderr.on("data", chunk => { output += chunk.toString(); });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(output)));
  });
  it("keeps the old file bytes available after the recipient switches to an updated certificate", async () => {
    await run();
    const recipient = db.collection("certificate_recipients").doc(emailHash("person1@example.test"));
    const prior = (await recipient.get()).data()!;
    const revisedBytes = Buffer.concat([png, Buffer.from("updated export")]);
    writeFileSync(join(dir, "001 · Person 1.png"), revisedBytes);
    await run();
    const revised = (await recipient.get()).data()!;
    expect(revised.file_id).not.toBe(prior.file_id);
    const chunks = db.collection("certificate_file_chunks");
    expect(Buffer.from((await chunks.doc(`${prior.file_id}_0`).get()).get("data"))).toEqual(png);
    expect(Buffer.from((await chunks.doc(`${revised.file_id}_0`).get()).get("data"))).toEqual(revisedBytes);
  }, 90_000);
});
