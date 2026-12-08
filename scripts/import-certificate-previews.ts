/** Private organizer previews. Never writes participant recipients or results. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { buildPlan, fileDocument, parseArgs as certificateArgs } from "./import-round2-certificates";
import { assertProject, assertProvenance, fileDocument as cardDocument } from "./import-finalist-cards";
import { chunkBuffer, checkReassembled, groupsOf, emailHash } from "./import-certificates";
import { normalizeEmail } from "../src/lib/validators";

export function parseArgs(args: readonly string[]) {
  const extra = { cardsDir: "finals-email/finalist-cards/png", provenance: "finals-email/finalist-cards/provenance.json", organizerEmail: "", organizerName: "" };
  const names: Record<string, keyof typeof extra> = { "--cards-dir": "cardsDir", "--provenance": "provenance", "--organizer-email": "organizerEmail", "--organizer-name": "organizerName" };
  const remaining: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const key = names[args[i]];
    if (!key) { remaining.push(args[i]); continue; }
    const value = args[++i];
    if (!value || value.startsWith("--")) throw new Error("Preview option needs a value.");
    extra[key] = value;
  }
  const options = certificateArgs(["--tier", "all", ...remaining]);
  if (options.tier !== "all") throw new Error("Preview import requires all certificates.");
  if (extra.organizerEmail || extra.organizerName) {
    const email = normalizeEmail(extra.organizerEmail);
    if (!email.valid || !email.normalized || !extra.organizerName.trim() || extra.organizerName.length > 200) throw new Error("A valid organizer email and name are both required.");
    extra.organizerEmail = email.normalized;
    extra.organizerName = extra.organizerName.trim();
  }
  return { ...options, ...extra };
}

export function previewPlan(options: ReturnType<typeof parseArgs>) {
  const manifest = readFileSync(options.manifest, "utf8");
  const emails = readFileSync(options.emails, "utf8");
  const ranking = readFileSync(options.ranking, "utf8");
  const certificates = buildPlan(manifest, emails, "all", options.dir, ranking).map(entry => {
    const bytes = readFileSync(entry.path);
    return { bytes, doc: { ...fileDocument(entry, bytes), asset_type: "certificate", preview_active: true } };
  });
  const cards = buildPlan(manifest, emails, "finalist", options.cardsDir, ranking).map(entry => ({ ...entry, bytes: readFileSync(entry.path) }));
  assertProvenance(readFileSync(options.provenance, "utf8"), cards);
  return [...certificates, ...cards.map(entry => ({ bytes: entry.bytes, doc: { ...cardDocument(entry, entry.bytes), preview_active: true } }))];
}

export function stalePreviewIds(existing: readonly { id: string; data: Record<string, unknown> }[], keep: ReadonlySet<string>) {
  return existing.filter(({ id, data }) => data.edition === "ascent-2026" && data.round === 2 && ["certificate", "finalist_card"].includes(String(data.asset_type)) && !keep.has(id)).map(row => row.id);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const plan = previewPlan(options);
  console.log(`Validated ${plan.length} private preview assets.`);
  if (!options.commit && !options.verify) { console.log("Dry run only. No writes."); return; }
  const projectId = process.env.FIREBASE_PROJECT_ID;
  assertProject(options.project, projectId);
  if (!getApps().length) initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { projectId, credential: cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n") }) });
  const db = getFirestore();
  const previews = db.collection("certificate_preview_assets");
  const chunks = db.collection("certificate_file_chunks");
  const keep = new Set(plan.map(entry => entry.doc.file_id));
  if (options.commit) {
    for (const entry of plan) {
      for (const group of groupsOf(chunkBuffer(entry.bytes).map((data, index) => ({ data, index })), 4)) {
        const batch = db.batch();
        group.forEach(chunk => batch.set(chunks.doc(`${entry.doc.file_id}_${chunk.index}`), { file_id: entry.doc.file_id, ...chunk }));
        await batch.commit();
      }
      await previews.doc(entry.doc.file_id).set({ ...entry.doc, imported_at: FieldValue.serverTimestamp() });
    }
    const existing = await previews.get();
    const stale = stalePreviewIds(existing.docs.map(doc => ({ id: doc.id, data: doc.data() })), keep);
    for (const group of groupsOf(stale, 400)) {
      const batch = db.batch(); group.forEach(id => batch.delete(previews.doc(id))); await batch.commit();
    }
    // Shared chunks remain available to participant downloads and older preview requests.
    if (options.organizerEmail) await db.collection("certificate_organizers").doc(emailHash(options.organizerEmail)).set({ enabled: true, name: options.organizerName });
    console.log(`Imported ${plan.length} private previews; removed ${stale.length} stale preview records.`);
  }
  if (options.verify) {
    const existing = await previews.get();
    if (stalePreviewIds(existing.docs.map(doc => ({ id: doc.id, data: doc.data() })), keep).length) throw new Error("Unexpected preview records.");
    for (const entry of plan) {
      const stored = await previews.doc(entry.doc.file_id).get();
      for (const [key, value] of Object.entries(entry.doc)) if (stored.get(key) !== value) throw new Error(`Preview ${entry.doc.file_id}: ${key} mismatch.`);
      const found = await db.getAll(...Array.from({ length: entry.doc.chunk_count }, (_, i) => chunks.doc(`${entry.doc.file_id}_${i}`)));
      const error = checkReassembled(entry.doc, found.map((doc, index) => {
        const bytes: unknown = doc.get("data");
        return doc.get("file_id") === entry.doc.file_id && doc.get("index") === index && bytes instanceof Uint8Array ? Buffer.from(bytes) : null;
      }));
      if (error) throw new Error(`Preview ${entry.doc.file_id}: ${error}.`);
    }
    if (options.organizerEmail) {
      const organizer = await db.collection("certificate_organizers").doc(emailHash(options.organizerEmail)).get();
      if (organizer.get("enabled") !== true || organizer.get("name") !== options.organizerName) throw new Error("Organizer preview access mismatch.");
    }
    console.log(`Verified ${plan.length} private previews.`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error instanceof Error ? error.message : "Preview import failed."); process.exitCode = 1; });
