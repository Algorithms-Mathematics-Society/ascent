/** Imports original finalist card PNGs using the frozen certificate identity mapping. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { buildPlan as certificatePlan, fileDocument as certificateDocument, parseArgs as certificateArgs } from "./import-round2-certificates";
import { chunkBuffer, checkReassembled, groupsOf } from "./import-certificates";

export function parseArgs(args: readonly string[]) {
  let provenance = "finals-email/finalist-cards/provenance.json";
  const remaining: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== "--provenance") { remaining.push(args[i]); continue; }
    const value = args[++i];
    if (!value || value.startsWith("--")) throw new Error("--provenance needs a value.");
    provenance = value;
  }
  const options = certificateArgs(["--tier", "finalist", "--dir", "finals-email/finalist-cards/png", ...remaining]);
  if (options.tier !== "finalist") throw new Error("Finalist cards require tier finalist.");
  return { ...options, provenance };
}
export function buildPlan(manifest: string, emails: string, dir: string, ranking: string) {
  return certificatePlan(manifest, emails, "finalist", dir, ranking);
}
export function fileDocument(entry: ReturnType<typeof buildPlan>[number], bytes: Buffer) {
  if (entry.tier !== "finalist" || entry.rank > 30) throw new Error("Card requires a finalist identity.");
  const doc = certificateDocument(entry, bytes);
  return { ...doc, asset_type: "finalist_card", file_id: `ascent-2026-card-${String(entry.rank).padStart(3, "0")}-${doc.file_sha256.slice(0, 12)}` };
}
/** Bind reviewed source bytes to identities before any database access or writes. */
export function assertProvenance(source: string, plan: readonly (ReturnType<typeof buildPlan>[number] & { bytes: Buffer })[]) {
  const value: unknown = JSON.parse(source);
  const assets = value && typeof value === "object" ? (value as Record<string, unknown>).assets : undefined;
  if (!Array.isArray(assets) || assets.length !== 30 || plan.length !== 30) throw new Error("Provenance must contain exactly 30 finalist cards.");
  const seen = new Set<number>();
  for (const asset of assets) {
    if (!asset || typeof asset !== "object") throw new Error("Invalid provenance entry.");
    const row = asset as Record<string, unknown>;
    const entry = plan.find(item => item.rank === row.rank);
    if (!entry || seen.has(entry.rank) || row.name !== entry.name || row.verification_code !== entry.code
      || row.bytes !== entry.bytes.length || row.sha256 !== createHash("sha256").update(entry.bytes).digest("hex")) {
      throw new Error(`Provenance mismatch at rank ${String(row.rank)}.`);
    }
    seen.add(entry.rank);
  }
}

export function assertFinalistIdentity(entry: ReturnType<typeof buildPlan>[number], existing: Record<string, unknown> | undefined) {
  const expected = { edition: "ascent-2026", round: 2, tier: "finalist", rank: entry.rank, name: entry.name, team: entry.team, verification_code: entry.code };
  if (!existing || Object.entries(expected).some(([key, value]) => existing[key] !== value)) throw new Error(`Rank ${entry.rank}: matching Round 2 finalist certificate is required.`);
}
export function staleCardIds(existing: readonly { id: string; data: Record<string, unknown> }[], keep: ReadonlySet<string>) {
  return existing.filter(({ id, data }) => data.edition === "ascent-2026" && data.round === 2 && data.tier === "finalist" && data.asset_type === "finalist_card" && !keep.has(id)).map(doc => doc.id);
}
export function assertProject(project: string | undefined, configured: string | undefined) {
  if (!configured || project !== configured) throw new Error("--project must match FIREBASE_PROJECT_ID.");
}
async function main() {
  const options = parseArgs(process.argv.slice(2));
  const plan = buildPlan(readFileSync(options.manifest, "utf8"), readFileSync(options.emails, "utf8"), options.dir, readFileSync(options.ranking, "utf8")).map(entry => {
    const bytes = readFileSync(entry.path);
    return { ...entry, bytes, doc: fileDocument(entry, bytes) };
  });
  assertProvenance(readFileSync(options.provenance, "utf8"), plan);
  console.log(`Validated ${plan.length} finalist cards against reviewed provenance.`);
  if (!options.commit && !options.verify) { console.log("Dry run only. No writes."); return; }
  const projectId = process.env.FIREBASE_PROJECT_ID;
  assertProject(options.project, projectId);
  if (!getApps().length) initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { projectId, credential: cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n") }) });
  const db = getFirestore();
  const recipients = db.collection("finalist_card_recipients");
  const files = db.collection("certificate_file_chunks");
  const keep = new Set(plan.map(entry => entry.hash));
  const existing = await recipients.get();
  const certificates = await db.getAll(...plan.map(entry => db.collection("round2_certificate_recipients").doc(entry.hash)));
  plan.forEach((entry, index) => {
    assertFinalistIdentity(entry, certificates[index].data());
    const prior = existing.docs.find(doc => doc.id === entry.hash);
    if (prior) {
      // A re-rank moves people between ranks; the card under this email must
      // still belong to the same person, identified by their verification code.
      if (prior.get("verification_code") !== entry.code || prior.get("edition") !== "ascent-2026" || prior.get("round") !== 2) throw new Error(`Rank ${entry.rank}: card recipient conflict.`);
      if (prior.get("asset_type") !== "finalist_card") throw new Error(`Rank ${entry.rank}: conflicting card asset type.`);
    }
  });
  if (options.commit) {
    for (const entry of plan) {
      for (const group of groupsOf(chunkBuffer(entry.bytes).map((data, index) => ({ data, index })), 4)) {
        const batch = db.batch();
        group.forEach(chunk => batch.set(files.doc(`${entry.doc.file_id}_${chunk.index}`), { file_id: entry.doc.file_id, ...chunk }));
        await batch.commit();
      }
      await recipients.doc(entry.hash).set({ ...entry.doc, imported_at: FieldValue.serverTimestamp() });
    }
    const stale = staleCardIds(existing.docs.map(doc => ({ id: doc.id, data: doc.data() })), keep);
    for (const group of groupsOf(stale, 400)) {
      const batch = db.batch(); group.forEach(id => batch.delete(recipients.doc(id))); await batch.commit();
    }
    // Retain superseded content-addressed chunks: another concurrent import or
    // download may still reference them. Garbage collection is a separate task.
    console.log(`Imported ${plan.length} cards; removed ${stale.length} stale card recipients.`);
  }
  if (options.verify) {
    const current = await recipients.get();
    if (staleCardIds(current.docs.map(doc => ({ id: doc.id, data: doc.data() })), keep).length) throw new Error("Unexpected finalist card recipients.");
    for (const entry of plan) {
      const stored = await recipients.doc(entry.hash).get();
      for (const [key, value] of Object.entries(entry.doc)) if (stored.get(key) !== value) throw new Error(`Rank ${entry.rank}: ${key} mismatch.`);
      const chunks = await db.getAll(...Array.from({ length: entry.doc.chunk_count }, (_, index) => files.doc(`${entry.doc.file_id}_${index}`)));
      const error = checkReassembled(entry.doc, chunks.map((chunk, index) => {
        const data: unknown = chunk.get("data");
        return chunk.get("file_id") === entry.doc.file_id && chunk.get("index") === index && data instanceof Uint8Array ? Buffer.from(data) : null;
      }));
      if (error) throw new Error(`Rank ${entry.rank}: ${error}.`);
    }
    console.log(`Verified ${plan.length} finalist cards against local files.`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error instanceof Error ? error.message : "Import failed."); process.exitCode = 1; });
