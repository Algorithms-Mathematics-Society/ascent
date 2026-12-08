/** Private inputs stay in finals-email/. Defaults to the 60 non-finalist certificates. */
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { cleanName, csvRecords, emailHash, sha256Hex, chunkBuffer, checkReassembled, groupsOf } from "./import-certificates";
import { normalizeEmail } from "../src/lib/validators";
import { ROUND2_CERTIFICATE_VERIFICATIONS } from "../src/content/round2CertificateVerifications";

type Tier = "finalist" | "round2";
type Options = { dir: string; manifest: string; emails: string; ranking: string; tier: Tier | "all"; commit: boolean; verify: boolean; project?: string };
export function parseArgs(args: readonly string[]): Options {
  const options: Options = { dir: "finals-email/round2-certs/png", manifest: "finals-email/round2-certs/manifest.csv", emails: "finals-email/round2-emails.json", ranking: "finals-email/round2-ranking.csv", tier: "round2", commit: false, verify: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--commit") options.commit = true;
    else if (arg === "--dry-run") options.commit = false;
    else if (arg === "--verify") options.verify = true;
    else if (["--dir", "--manifest", "--emails", "--ranking", "--tier", "--project"].includes(arg)) {
      const value = args[++i];
      if (!value || value.startsWith("--")) throw new Error(`${arg} needs a value.`);
      Object.assign(options, { [arg.slice(2)]: value });
    } else throw new Error(`Unknown argument ${arg}.`);
  }
  if (!["finalist", "round2", "all"].includes(options.tier)) throw new Error("Invalid tier.");
  return options;
}

export function buildPlan(manifest: string, emailsSource: string, tier: Options["tier"], dir: string, rankingSource: string) {
  const emails: unknown = JSON.parse(emailsSource);
  if (!emails || typeof emails !== "object" || Array.isArray(emails)) throw new Error("Invalid email map.");
  const ranking = new Map<number, { name: string; team: string }>();
  for (const row of csvRecords(rankingSource, ["rank", "name", "team"])) {
    const rank = Number(row.rank);
    if (!Number.isSafeInteger(rank) || rank < 1 || ranking.has(rank)) throw new Error("Invalid identity ranking.");
    ranking.set(rank, { name: cleanName(row.name).toLowerCase(), team: cleanName(row.team).toLowerCase() });
  }
  const seenRanks = new Set<number>();
  const seenEmails = new Set<string>();
  const rows = csvRecords(manifest, ["rank", "tier", "name", "team", "verify_code"]);
  const entries = rows.map(row => {
    const rank = Number(row.rank);
    const record = ROUND2_CERTIFICATE_VERIFICATIONS.find(item => item.rank === rank);
    if (!record || seenRanks.has(rank) || record.tier !== row.tier || record.team !== row.team || record.code !== row.verify_code) throw new Error(`Invalid manifest at rank ${rank}.`);
    const identity = ranking.get(rank);
    if (!identity || identity.name !== cleanName(row.name).toLowerCase() || identity.team !== cleanName(row.team).toLowerCase()) throw new Error(`Identity mismatch at rank ${rank}; reconcile ranking and email ownership before importing.`);
    seenRanks.add(rank);
    if (!row.name.trim() || row.name.length > 200 || /[\/\\\x00]/.test(row.name)) throw new Error(`Invalid name at rank ${rank}.`);
    const raw = (emails as Record<string, unknown>)[String(rank)];
    const email = normalizeEmail(typeof raw === "string" ? raw : "");
    if (!email.valid || !email.normalized) throw new Error(`Missing or invalid email at rank ${rank}.`);
    const hash = emailHash(email.normalized);
    if (seenEmails.has(hash)) throw new Error(`Duplicate email at rank ${rank}.`);
    seenEmails.add(hash);
    return { rank, tier: record.tier, name: row.name, team: row.team, code: row.verify_code, hash, path: join(dir, `${String(rank).padStart(3, "0")} · ${row.name}.png`) };
  });
  if (entries.length !== ROUND2_CERTIFICATE_VERIFICATIONS.length) throw new Error("Manifest must contain all 90 certificates.");
  return entries.filter(entry => tier === "all" || entry.tier === tier);
}

export function fileDocument(entry: ReturnType<typeof buildPlan>[number], bytes: Buffer) {
  if (bytes.length > 4 * 1024 * 1024 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error(`Rank ${entry.rank}: invalid or oversized PNG.`);
  const digest = sha256Hex(bytes);
  return { edition: "ascent-2026", round: 2, rank: entry.rank, tier: entry.tier, name: entry.name, team: entry.team, verification_code: entry.code, file_id: `ascent-2026-r2-${String(entry.rank).padStart(3, "0")}-${digest.slice(0, 12)}`, file_bytes: bytes.length, file_sha256: digest, chunk_count: chunkBuffer(bytes).length, content_type: "image/png" };
}

export function staleRecipientIds(
  existing: readonly { id: string; edition: unknown; round: unknown; tier: unknown }[],
  keep: ReadonlySet<string>,
  tier: Options["tier"],
): string[] {
  return existing.filter(doc => doc.edition === "ascent-2026" && doc.round === 2 && (tier === "all" || doc.tier === tier) && !keep.has(doc.id)).map(doc => doc.id);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const plan = buildPlan(readFileSync(options.manifest, "utf8"), readFileSync(options.emails, "utf8"), options.tier, options.dir, readFileSync(options.ranking, "utf8")).map(entry => {
    const bytes = readFileSync(entry.path);
    return { ...entry, bytes, doc: fileDocument(entry, bytes) };
  });
  console.log(`Validated ${plan.length} certificates; tier ${options.tier}.`);
  if (!options.commit && !options.verify) { console.log("Dry run only. No writes."); return; }
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId || options.project !== projectId) throw new Error("--project must match FIREBASE_PROJECT_ID.");
  if (!getApps().length) initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { projectId, credential: cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n") }) });
  const db = getFirestore();
  const recipients = db.collection("round2_certificate_recipients");
  const files = db.collection("certificate_file_chunks");
  const existing = await recipients.get();
  for (const entry of plan) {
    const prior = existing.docs.find(doc => doc.id === entry.hash);
    if (prior && (prior.get("rank") !== entry.rank || prior.get("round") !== 2 || prior.get("edition") !== "ascent-2026")) throw new Error(`Recipient conflict at rank ${entry.rank}.`);
  }
  if (options.commit) {
    for (const entry of plan) {
      const chunks = chunkBuffer(entry.bytes);
      for (const group of groupsOf(chunks.map((data, index) => ({ data, index })), 4)) {
        const batch = db.batch();
        for (const chunk of group) batch.set(files.doc(`${entry.doc.file_id}_${chunk.index}`), { file_id: entry.doc.file_id, ...chunk });
        await batch.commit();
      }
      await recipients.doc(entry.hash).set({ ...entry.doc, imported_at: FieldValue.serverTimestamp() });
    }
    // Cleanup is restricted to the selected tiers and this edition.
    const keep = new Set(plan.map(entry => entry.hash));
    const stale = staleRecipientIds(existing.docs.map(doc => ({ id: doc.id, edition: doc.get("edition"), round: doc.get("round"), tier: doc.get("tier") })), keep, options.tier);
    for (const group of groupsOf(stale, 400)) { const batch = db.batch(); group.forEach(id => batch.delete(recipients.doc(id))); await batch.commit(); }
    for (const entry of plan) {
      const prefix = `ascent-2026-r2-${String(entry.rank).padStart(3, "0")}-`;
      const old = await files.where("file_id", ">=", prefix).where("file_id", "<=", `${prefix}\uf8ff`).get();
      for (const group of groupsOf(old.docs.filter(doc => doc.get("file_id") !== entry.doc.file_id), 400)) { const batch = db.batch(); group.forEach(doc => batch.delete(doc.ref)); await batch.commit(); }
    }
    console.log(`Imported ${plan.length} certificates; removed ${stale.length} stale recipients.`);
  }
  if (options.verify) {
    const current = await recipients.get();
    const stale = staleRecipientIds(current.docs.map(doc => ({ id: doc.id, edition: doc.get("edition"), round: doc.get("round"), tier: doc.get("tier") })), new Set(plan.map(entry => entry.hash)), options.tier);
    if (stale.length) throw new Error(`Verification failed: ${stale.length} unexpected recipient(s) in selected tier(s).`);
    for (const entry of plan) {
      const stored = await recipients.doc(entry.hash).get();
      for (const [key, value] of Object.entries(entry.doc)) if (stored.get(key) !== value) throw new Error(`Rank ${entry.rank}: ${key} mismatch.`);
      const chunks = await db.getAll(...Array.from({ length: entry.doc.chunk_count }, (_, index) => files.doc(`${entry.doc.file_id}_${index}`)));
      const error = checkReassembled(entry.doc, chunks.map((chunk, index) => chunk.get("file_id") === entry.doc.file_id && chunk.get("index") === index ? Buffer.from(chunk.get("data")) : null));
      if (error) throw new Error(`Rank ${entry.rank}: ${error}.`);
    }
    console.log(`Verified ${plan.length} certificates against local files.`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error instanceof Error ? error.message : "Import failed."); process.exitCode = 1; });
