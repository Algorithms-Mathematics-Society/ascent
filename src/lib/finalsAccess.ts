import "server-only";

import { verifyAdminSessionValue } from "@/lib/adminAuth";
import { ADMIN_SESSION_COOKIE } from "@/lib/adminSecurity";
import { adminDb } from "@/lib/firebaseAdmin";
import type { FinalsViewer } from "@/lib/finalistCheckin";
import {
  FINALS_GATE_PATH,
  FINALS_SESSION_COOKIE,
  parseGate,
  verifySession,
  type FinalsGate,
} from "@/lib/finalsGate";

/** The finals login is shared: `sid` is what tells its devices apart in the history. */
export type FinalsActor = FinalsViewer & { sid: string | null; uid: string | null };

const GATE_CACHE_MS = 30_000;
let cached: { gate: FinalsGate; readAt: number } | null = null;

/** Throws when Firestore cannot be read: an outage must not look like a sign-out. */
export async function readFinalsGate(): Promise<FinalsGate | null> {
  const snapshot = await adminDb
    .collection(FINALS_GATE_PATH.collection)
    .doc(FINALS_GATE_PATH.doc)
    .get();
  const gate = parseGate(snapshot.data());
  cached = gate ? { gate, readAt: Date.now() } : null;
  return gate;
}

async function finalsSession(value: string) {
  const known = cached && Date.now() - cached.readAt < GATE_CACHE_MS ? cached.gate : null;
  const session = known ? verifySession(value, known) : null;
  if (session) return session;
  // The cached gate may predate a password change, so a refusal is always
  // decided on a fresh read.
  const gate = await readFinalsGate();
  return gate ? verifySession(value, gate) : null;
}

/** Access to the check-in roster only. Never use this to guard an admin page. */
export async function getFinalsActor(
  cookieValue: (name: string) => string | undefined,
): Promise<FinalsActor | null> {
  const finalsCookie = cookieValue(FINALS_SESSION_COOKIE);
  const session = finalsCookie ? await finalsSession(finalsCookie) : null;
  if (session) return { email: session.email, via: "finals", sid: session.sid, uid: null };

  const adminCookie = cookieValue(ADMIN_SESSION_COOKIE);
  const admin = adminCookie ? await verifyAdminSessionValue(adminCookie) : null;
  return admin ? { email: admin.email, via: "admin", sid: null, uid: admin.uid } : null;
}
