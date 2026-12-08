import "server-only";
import { createHash } from "node:crypto";
import { adminDb } from "../firebaseAdmin";
import { SITE_ORIGIN } from "../../content/site";
import { verifyCertificateSession } from "./tokens";
import {
  CERTIFICATE_ISSUED_ON,
  type CertificateSummary,
  type Round2Summary,
  type OrganizerSummary,
  type CertificatePreviewAsset,
} from "./shared";
import {
  buildRound2Summary,
  clearRound2Cache,
  getCachedRound2Result,
} from "./round2";

export { CERTIFICATE_ISSUED_ON, type CertificateSummary };

export const CERTIFICATE_RECIPIENTS = "certificate_recipients";
export const CERTIFICATE_FILE_CHUNKS = "certificate_file_chunks";
export const CERTIFICATE_CODES = "certificate_codes";
export const ROUND2_CERTIFICATE_RECIPIENTS = "round2_certificate_recipients";
export const FINALIST_CARD_RECIPIENTS = "finalist_card_recipients";
export const CERTIFICATE_ORGANIZERS = "certificate_organizers";
export const CERTIFICATE_PREVIEW_ASSETS = "certificate_preview_assets";
const MAX_CHUNKS = 8;
// Vercel caps a function response body at 4.5MB; the whole file is one response.
const MAX_FILE_BYTES = 4 * 1024 * 1024;

export type CertificateRecipient = {
  name: string;
  rank: number;
  verificationCode: string;
  fileId: string;
  fileBytes: number;
  fileSha256: string;
  chunkCount: number;
  tier?: "finalist" | "round2";
  team?: string;
};

export function parseCertificateOrganizer(data: Record<string, unknown> | undefined): OrganizerSummary | null {
  return data?.enabled === true && typeof data.name === "string" && data.name.trim() && data.name.length <= 200
    ? { name: data.name.trim() } : null;
}

/** Role is never cached or embedded in the session: revocation takes effect on the next request. */
export async function getCertificateOrganizer(emailHash: string): Promise<OrganizerSummary | null> {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return null;
  return parseCertificateOrganizer((await adminDb.collection(CERTIFICATE_ORGANIZERS).doc(emailHash).get()).data());
}

export function parseCertificatePreviewAsset(id: string, data: Record<string, unknown> | undefined): { recipient: CertificateRecipient; summary: CertificatePreviewAsset } | null {
  if (!data || data.preview_active !== true || data.file_id !== id || (data.asset_type !== "certificate" && data.asset_type !== "finalist_card")) return null;
  const kind = data.asset_type;
  const recipient = kind === "finalist_card" ? parseFinalistCardRecipient(data) : parseRound2Recipient(data);
  if (!recipient || !recipient.tier || !recipient.team) return null;
  const expectedId = `ascent-2026-${kind === "finalist_card" ? "card" : "r2"}-${String(recipient.rank).padStart(3, "0")}-${recipient.fileSha256.slice(0, 12)}`;
  if (id !== expectedId) return null;
  const filename = kind === "finalist_card" ? finalistCardFilename(recipient.name) : buildCertificateSummary(recipient).filename;
  return { recipient, summary: { id, name: recipient.name, rank: recipient.rank, tier: recipient.tier, kind, filename, team: recipient.team } };
}

/** Call only after a fresh organizer role check. */
export async function listCertificatePreviewAssets(): Promise<CertificatePreviewAsset[]> {
  const snapshot = await adminDb.collection(CERTIFICATE_PREVIEW_ASSETS).get();
  return snapshot.docs.flatMap(doc => {
    const asset = parseCertificatePreviewAsset(doc.id, doc.data());
    return asset ? [asset.summary] : [];
  }).sort((a, b) => a.rank - b.rank || a.kind.localeCompare(b.kind));
}

/** Call only after a fresh organizer role check. */
export async function getCertificatePreviewAsset(id: string): Promise<{ recipient: CertificateRecipient; summary: CertificatePreviewAsset } | null> {
  if (!/^ascent-2026-(?:r2|card)-\d{3}-[a-f0-9]{12}$/.test(id)) return null;
  const snapshot = await adminDb.collection(CERTIFICATE_PREVIEW_ASSETS).doc(id).get();
  return parseCertificatePreviewAsset(id, snapshot.data());
}

export class CertificateIntegrityError extends Error {
  constructor(readonly reason: string) {
    super(`certificate_integrity_${reason}`);
  }
}

/** ASCII letters, digits and single hyphens only. Never empty. */
export function certificateNameSlug(name: string) {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug || "Participant";
}

export function certificateFilename(name: string) {
  return `Ascent-26-Round-1-Certificate-${certificateNameSlug(name)}.png`;
}

/** Validate a stored recipient document; anything unexpected fails closed. */
export function parseRecipient(
  data: Record<string, unknown> | undefined,
): CertificateRecipient | null {
  if (
    !data ||
    data.edition !== "ascent-2026" ||
    data.round !== 1 ||
    data.content_type !== "image/png"
  )
    return null;
  const {
    name,
    rank,
    verification_code: code,
    file_id: fileId,
    file_bytes: bytes,
    file_sha256: digest,
    chunk_count: chunks,
  } = data;
  if (typeof name !== "string" || !name.trim() || name.length > 200)
    return null;
  if (
    typeof rank !== "number" ||
    !Number.isSafeInteger(rank) ||
    rank < 1 ||
    rank > 10000
  )
    return null;
  if (typeof code !== "string" || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code))
    return null;
  if (typeof fileId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(fileId))
    return null;
  if (
    typeof bytes !== "number" ||
    !Number.isSafeInteger(bytes) ||
    bytes < 1 ||
    bytes > MAX_FILE_BYTES
  )
    return null;
  if (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) return null;
  if (
    typeof chunks !== "number" ||
    !Number.isSafeInteger(chunks) ||
    chunks < 1 ||
    chunks > MAX_CHUNKS
  )
    return null;
  return {
    name: name.trim(),
    rank,
    verificationCode: code,
    fileId,
    fileBytes: bytes,
    fileSha256: digest,
    chunkCount: chunks,
  };
}

export function parseRound2Recipient(data: Record<string, unknown> | undefined): CertificateRecipient | null {
  if (!data || data.round !== 2 || (data.tier !== "finalist" && data.tier !== "round2") || typeof data.team !== "string" || !data.team.trim() || data.team.length > 200) return null;
  const recipient = parseRecipient({ ...data, round: 1 });
  if (!recipient || recipient.rank > 97 || (data.tier === "finalist") !== (recipient.rank <= 30)) return null;
  if (!recipient.fileId.startsWith(`ascent-2026-r2-${String(recipient.rank).padStart(3, "0")}-`)) return null;
  return { ...recipient, tier: data.tier, team: data.team };
}

export function finalistCardFilename(name: string) {
  return `Ascent-26-Finalist-Card-${certificateNameSlug(name)}.png`;
}

export function parseFinalistCardRecipient(data: Record<string, unknown> | undefined): CertificateRecipient | null {
  if (!data || data.round !== 2 || data.asset_type !== "finalist_card" || data.tier !== "finalist" || typeof data.team !== "string" || !data.team.trim() || data.team.length > 200) return null;
  const recipient = parseRecipient({ ...data, round: 1 });
  if (!recipient || recipient.rank > 30 || !recipient.fileId.startsWith(`ascent-2026-card-${String(recipient.rank).padStart(3, "0")}-`)) return null;
  return { ...recipient, tier: "finalist", team: data.team };
}

export function finalistCardMatchesCertificate(card: CertificateRecipient | null, certificate: CertificateRecipient | null): boolean {
  return !!card && !!certificate && certificate.tier === "finalist"
    && card.rank === certificate.rank && card.name === certificate.name
    && card.team === certificate.team && card.verificationCode === certificate.verificationCode;
}

const finalistCardCache = new Map<string, { recipient: CertificateRecipient; expires: number }>();
const finalistCardReads = new Map<string, Promise<CertificateRecipient | null>>();
async function getCachedFinalistCardRecipient(emailHash: string): Promise<CertificateRecipient | null> {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return null;
  const cached = finalistCardCache.get(emailHash);
  if (cached && cached.expires > Date.now()) return cached.recipient;
  finalistCardCache.delete(emailHash);
  const pending = finalistCardReads.get(emailHash);
  if (pending) return pending;
  const read = adminDb.collection(FINALIST_CARD_RECIPIENTS).doc(emailHash).get().then(snapshot => {
    const recipient = parseFinalistCardRecipient(snapshot.data());
    if (recipient) {
      finalistCardCache.set(emailHash, { recipient, expires: Date.now() + 60_000 });
      if (finalistCardCache.size > 500) finalistCardCache.delete(finalistCardCache.keys().next().value!);
    }
    return recipient;
  }).finally(() => { if (finalistCardReads.get(emailHash) === read) finalistCardReads.delete(emailHash); });
  finalistCardReads.set(emailHash, read);
  return read;
}

/** Download eligibility is fresh: cached metadata must never grant access after a finalist changes. */
export async function getCurrentFinalistCardRecipient(emailHash: string): Promise<CertificateRecipient | null> {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return null;
  const [certificate, card] = await Promise.all([
    adminDb.collection(ROUND2_CERTIFICATE_RECIPIENTS).doc(emailHash).get(),
    adminDb.collection(FINALIST_CARD_RECIPIENTS).doc(emailHash).get(),
  ]);
  const recipient = parseFinalistCardRecipient(card.data());
  return finalistCardMatchesCertificate(recipient, parseRound2Recipient(certificate.data())) ? recipient : null;
}

/** Optional card metadata never prevents the existing certificate from loading. */
export async function buildRound2CertificateSummary(emailHash: string, recipient: CertificateRecipient): Promise<CertificateSummary> {
  const summary = buildCertificateSummary(recipient);
  if (recipient.tier !== "finalist") return summary;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    // OTP redemption has already consumed the code. Optional metadata must not
    // delay the session response beyond the client deadline. The shared read
    // keeps its rejection handler and may populate the cache after this budget.
    const card = await Promise.race([
      getCachedFinalistCardRecipient(emailHash),
      new Promise<null>(resolve => { deadline = setTimeout(() => resolve(null), 1_000); }),
    ]);
    if (finalistCardMatchesCertificate(card, recipient)) summary.finalistCard = { filename: finalistCardFilename(recipient.name) };
  } catch { /* An optional asset outage does not break certificate access. */ }
  finally { if (deadline !== undefined) clearTimeout(deadline); }
  return summary;
}

const round2CertificateCache = new Map<string, { recipient: CertificateRecipient; expires: number }>();
const round2CertificateReads = new Map<string, Promise<CertificateRecipient | null>>();
export function rememberRound2CertificateRecipient(hash: string, recipient: CertificateRecipient) {
  round2CertificateCache.delete(hash);
  round2CertificateCache.set(hash, { recipient, expires: Date.now() + 60_000 });
  if (round2CertificateCache.size > 500) round2CertificateCache.delete(round2CertificateCache.keys().next().value!);
}
/** Fresh ownership lookup for downloads; metadata caches cannot authorize a file. */
export async function getCurrentRound2CertificateRecipient(emailHash: string): Promise<CertificateRecipient | null> {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return null;
  const snapshot = await adminDb.collection(ROUND2_CERTIFICATE_RECIPIENTS).doc(emailHash).get();
  return snapshot.exists ? parseRound2Recipient(snapshot.data()) : null;
}

export async function getRound2CertificateRecipient(emailHash: string): Promise<CertificateRecipient | null> {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return null;
  const cached = round2CertificateCache.get(emailHash);
  if (cached && cached.expires > Date.now()) return cached.recipient;
  round2CertificateCache.delete(emailHash);
  const pending = round2CertificateReads.get(emailHash);
  if (pending) return pending;
  const read = adminDb.collection(ROUND2_CERTIFICATE_RECIPIENTS).doc(emailHash).get().then(snapshot => {
    const recipient = snapshot.exists ? parseRound2Recipient(snapshot.data()) : null;
    if (recipient) rememberRound2CertificateRecipient(emailHash, recipient);
    return recipient;
  }).finally(() => { round2CertificateReads.delete(emailHash); });
  round2CertificateReads.set(emailHash, read);
  return read;
}

export function buildCertificateSummary(
  recipient: CertificateRecipient,
): CertificateSummary {
  return {
    name: recipient.name,
    rank: recipient.rank,
    verificationCode: recipient.verificationCode,
    verifyUrl: `${SITE_ORIGIN}/v/${recipient.verificationCode}`,
    filename: recipient.tier ? `Ascent-26-${recipient.tier === "finalist" ? "Finalist" : "Round-2"}-Certificate-${certificateNameSlug(recipient.name)}.png` : certificateFilename(recipient.name),
    issuedOn: recipient.tier ? "9 December 2026" : CERTIFICATE_ISSUED_ON,
    ...(recipient.tier ? { tier: recipient.tier, team: recipient.team } : {}),
  };
}

export async function getCertificateRecipient(
  emailHash: string,
): Promise<CertificateRecipient | null> {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return null;
  const snapshot = await adminDb
    .collection(CERTIFICATE_RECIPIENTS)
    .doc(emailHash)
    .get();
  return snapshot.exists ? parseRecipient(snapshot.data()) : null;
}

// A signed-in visitor can request /me repeatedly within seconds,
// so warm instances keep each parsed recipient briefly. Downloads read ownership
// directly before serving bytes. Only valid records are
// kept (never "not found"), keyed by the 64-hex email hash a signed session
// carries. Code issuance and code redemption always read Firestore directly.
const RECIPIENT_CACHE_TTL_MS = 60_000;
const RECIPIENT_CACHE_LIMIT = 500;
const recipientCache = new Map<
  string,
  { recipient: CertificateRecipient; expires: number }
>();
const recipientReads = new Map<string, Promise<CertificateRecipient | null>>();

/** Store a recipient that was just read from Firestore, e.g. inside the verify transaction. */
export function rememberCertificateRecipient(
  emailHash: string,
  recipient: CertificateRecipient,
  now = Date.now(),
) {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return;
  recipientCache.delete(emailHash);
  recipientCache.set(emailHash, {
    recipient,
    expires: now + RECIPIENT_CACHE_TTL_MS,
  });
  if (recipientCache.size > RECIPIENT_CACHE_LIMIT) {
    const oldest = recipientCache.keys().next().value;
    if (oldest !== undefined) recipientCache.delete(oldest);
  }
}

/**
 * Recipient lookup for signed-in metadata reads (/me). A fresh cached
 * record costs no round trip; concurrent misses for one hash share one read.
 */
export async function getCachedCertificateRecipient(
  emailHash: string,
): Promise<CertificateRecipient | null> {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return null;
  const cached = recipientCache.get(emailHash);
  if (cached && cached.expires > Date.now()) return cached.recipient;
  if (cached) recipientCache.delete(emailHash);
  const pending = recipientReads.get(emailHash);
  if (pending) return pending;
  const read = getCertificateRecipient(emailHash)
    .then((recipient) => {
      if (recipient) rememberCertificateRecipient(emailHash, recipient);
      return recipient;
    })
    .finally(() => {
      if (recipientReads.get(emailHash) === read) recipientReads.delete(emailHash);
    });
  recipientReads.set(emailHash, read);
  return read;
}

export type PortalResults = {
  organizer?: OrganizerSummary;
  certificate: CertificateSummary | null;
  round2: Round2Summary | null;
  round2Certificate: CertificateSummary | null;
};

/**
 * Resolve a session cookie value to everything the holder can see: the
 * Round 1 certificate and the Round 2 result, either of which may be absent.
 * Null when the session is invalid or no result or certificate exists.
 */
export async function portalResultsForSession(
  token: unknown,
): Promise<PortalResults | null> {
  const claims = verifyCertificateSession(token);
  if (!claims) return null;
  const [recipient, round2, round2Certificate, organizer] = await Promise.all([
    getCachedCertificateRecipient(claims.emailHash),
    getCachedRound2Result(claims.emailHash),
    getRound2CertificateRecipient(claims.emailHash),
    getCertificateOrganizer(claims.emailHash).catch(() => null),
  ]);
  if (!recipient && !round2 && !round2Certificate && !organizer) return null;
  return {
    ...(organizer ? { organizer } : {}),
    certificate: recipient ? buildCertificateSummary(recipient) : null,
    round2Certificate: round2Certificate ? await buildRound2CertificateSummary(claims.emailHash, round2Certificate) : null,
    round2: round2 ? buildRound2Summary(round2, !recipient) : null,
  };
}

/** Firestore bytes arrive as Buffer, Uint8Array or a Bytes-like object depending on the SDK. */
export function chunkBytes(data: unknown): Buffer | null {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array)
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (
    data &&
    typeof (data as { toUint8Array?: unknown }).toUint8Array === "function"
  ) {
    const value = (data as { toUint8Array: () => unknown }).toUint8Array();
    return value instanceof Uint8Array
      ? Buffer.from(value.buffer, value.byteOffset, value.byteLength)
      : null;
  }
  return null;
}

type ChunkDoc = {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
};

/** Concatenate chunks in order and check the stored length and sha256. Throws on any mismatch. */
export function assembleCertificateFile(
  recipient: CertificateRecipient,
  chunks: ChunkDoc[],
): Buffer {
  if (chunks.length !== recipient.chunkCount)
    throw new CertificateIntegrityError("chunk_count");
  const parts = chunks.map((chunk, index) => {
    const data = chunk.exists ? chunk.data() : undefined;
    if (!data || data.file_id !== recipient.fileId || data.index !== index)
      throw new CertificateIntegrityError("chunk_missing");
    const bytes = chunkBytes(data.data);
    if (!bytes) throw new CertificateIntegrityError("chunk_type");
    return bytes;
  });
  const file = Buffer.concat(parts);
  if (file.byteLength !== recipient.fileBytes)
    throw new CertificateIntegrityError("length");
  if (createHash("sha256").update(file).digest("hex") !== recipient.fileSha256)
    throw new CertificateIntegrityError("sha256");
  return file;
}

// Warm instances keep recently served files, keyed by content hash, so a
// repeat download skips the Firestore chunk reads. About 2MB each, so bounded.
// Concurrent misses for one file share a single in-flight chunk read.
const FILE_CACHE_LIMIT = 16;
const fileCache = new Map<string, Buffer>();
const fileLoads = new Map<string, Promise<Buffer>>();

/** Tests rewrite chunks in place under one id; production ids are content-addressed. */
export function clearCertificateFileCache() {
  fileCache.clear();
  fileLoads.clear();
}

/** Drop every warm-instance cache (files, recipients and Round 2 results). */
export function clearCertificateCaches() {
  clearCertificateFileCache();
  recipientCache.clear();
  recipientReads.clear();
  clearRound2Cache();
  round2CertificateCache.clear();
  round2CertificateReads.clear();
  finalistCardCache.clear();
  finalistCardReads.clear();
}

async function readCertificateFile(
  recipient: CertificateRecipient,
): Promise<Buffer> {
  const collection = adminDb.collection(CERTIFICATE_FILE_CHUNKS);
  const refs = Array.from({ length: recipient.chunkCount }, (_, index) =>
    collection.doc(`${recipient.fileId}_${index}`),
  );
  const [first, ...rest] = refs;
  const chunks = await adminDb.getAll(first, ...rest);
  return assembleCertificateFile(recipient, chunks);
}

export async function loadCertificateFile(
  recipient: CertificateRecipient,
): Promise<Buffer> {
  const cacheKey = `${recipient.fileId}:${recipient.fileSha256}:${recipient.fileBytes}:${recipient.chunkCount}`;
  const cached = fileCache.get(cacheKey);
  if (cached) {
    fileCache.delete(cacheKey);
    fileCache.set(cacheKey, cached);
    return cached;
  }
  const pending = fileLoads.get(cacheKey);
  if (pending) return pending;
  // Only a file that passed the length and sha256 checks is shared or cached;
  // a failed load is forgotten so the next request reads again.
  const load = readCertificateFile(recipient)
    .then((file) => {
      fileCache.set(cacheKey, file);
      if (fileCache.size > FILE_CACHE_LIMIT) {
        const oldest = fileCache.keys().next().value;
        if (oldest !== undefined) fileCache.delete(oldest);
      }
      return file;
    })
    .finally(() => {
      if (fileLoads.get(cacheKey) === load) fileLoads.delete(cacheKey);
    });
  fileLoads.set(cacheKey, load);
  return load;
}
