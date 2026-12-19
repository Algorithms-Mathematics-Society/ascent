import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { adminDb } from "@/lib/firebaseAdmin";
import {
  TICKET_SIGNATURE_LENGTH,
  formatTicketCode,
  parseTicketCode,
  type TicketCode,
} from "@/lib/tickets/code";

/**
 * Signs and checks printed tickets.
 *
 * The secret is its own document, **not** the finals gate's session secret.
 * Changing the finals password mints a new gate secret on purpose, to sign
 * every phone out; tickets are printed and emailed days ahead, so sharing that
 * secret would mean a password change silently invalidated paper already in
 * people's hands. This one is created once and then left alone.
 */
const PATH = { collection: "admin_config", doc: "finals_tickets" } as const;

const ref = () => adminDb.collection(PATH.collection).doc(PATH.doc);

const isSecret = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

let cached: string | null = null;

/**
 * Reads the signing secret, creating it on first use.
 *
 * The create runs in a transaction: two ticket builds started at once would
 * otherwise each write their own secret, and whichever landed second would
 * invalidate the codes the first had already drawn into a PDF.
 */
export async function ticketSecret(): Promise<string> {
  if (cached) return cached;
  const secret = await adminDb.runTransaction(async (transaction) => {
    const existing = (await transaction.get(ref())).data()?.secret;
    if (isSecret(existing)) return existing;
    const minted = randomBytes(32).toString("hex");
    transaction.set(ref(), { secret: minted, created_at: new Date() }, { merge: true });
    return minted;
  });
  cached = secret;
  return secret;
}

/** Base32 (RFC 4648) of the first bytes of the digest, uppercase, no padding. */
function base32(bytes: Buffer, length: number): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < length) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    if (out.length >= length) break;
  }
  return out;
}

function signature(secret: string, id: string): string {
  const digest = createHmac("sha256", Buffer.from(secret, "hex"))
    .update(`ticket:${id}`)
    .digest();
  return base32(digest, TICKET_SIGNATURE_LENGTH);
}

export async function signTicket(id: string): Promise<string> {
  return formatTicketCode(id, signature(await ticketSecret(), id));
}

/**
 * Returns the person id a scanned code stands for, or null if it was never
 * issued. Compared in constant time, and only after both sides are known to be
 * the same length, since timingSafeEqual throws on a mismatch.
 */
export async function verifyTicketCode(value: unknown): Promise<string | null> {
  const parsed: TicketCode | null = parseTicketCode(value);
  if (!parsed) return null;
  const expected = signature(await ticketSecret(), parsed.id);
  const given = Buffer.from(parsed.signature, "utf8");
  const want = Buffer.from(expected, "utf8");
  return given.length === want.length && timingSafeEqual(given, want) ? parsed.id : null;
}
