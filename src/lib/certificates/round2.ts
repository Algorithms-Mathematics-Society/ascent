import "server-only";
import { adminDb } from "../firebaseAdmin";
import {
  ROUND2_OUTCOMES,
  round2Standing,
  type Round2Outcome,
  type Round2Standing,
  type Round2Summary,
} from "./shared";

export const ROUND2_RESULTS = "round2_results";
const MAX_TOTAL = 10000;

export type Round2Result = {
  name: string;
  rank: number;
  total: number;
  team: string;
  part: number;
  outcome: Round2Outcome;
  checksPassed: number | null;
  checksTotal: number | null;
  score: number;
  standing: Round2Standing;
};

function isText(value: unknown): value is string {
  return (
    typeof value === "string" && value.trim() !== "" && value.length <= 200
  );
}

function isInt(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

/**
 * Validate a stored round2_results document; anything unexpected fails
 * closed. Only the listed fields are read, so nothing else stored on the
 * document can ever reach a response.
 */
export function parseRound2Result(
  data: Record<string, unknown> | undefined,
): Round2Result | null {
  if (!data || data.edition !== "ascent-2026" || data.round !== 2) return null;
  const {
    name,
    rank,
    total,
    team,
    part,
    outcome,
    checks_passed: passed,
    checks_total: checksTotal,
    score,
    standing,
  } = data;
  if (!isText(name) || !isText(team)) return null;
  if (!isInt(total, 1, MAX_TOTAL) || !isInt(rank, 1, total)) return null;
  if (!isInt(part, 1, 4)) return null;
  if (!(ROUND2_OUTCOMES as readonly unknown[]).includes(outcome)) return null;
  if (passed === null || checksTotal === null) {
    if (passed !== null || checksTotal !== null) return null;
  } else if (!isInt(checksTotal, 1, 1000) || !isInt(passed, 0, checksTotal))
    return null;
  if (typeof score !== "number" || !Number.isFinite(score)) return null;
  if (standing !== round2Standing(rank)) return null;
  return {
    name: name.trim(),
    rank,
    total,
    team: team.trim(),
    part,
    outcome: outcome as Round2Outcome,
    checksPassed: passed as number | null,
    checksTotal: checksTotal as number | null,
    score,
    standing: standing as Round2Standing,
  };
}

/** The client view. The name is included only when no certificate already carries it. */
export function buildRound2Summary(
  result: Round2Result,
  includeName: boolean,
): Round2Summary {
  const summary: Round2Summary = {
    rank: result.rank,
    total: result.total,
    team: result.team,
    part: result.part,
    outcome: result.outcome,
    checksPassed: result.checksPassed,
    checksTotal: result.checksTotal,
    score: result.score,
    standing: result.standing,
  };
  if (includeName) summary.name = result.name;
  return summary;
}

export async function getRound2Result(
  emailHash: string,
): Promise<Round2Result | null> {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return null;
  const snapshot = await adminDb
    .collection(ROUND2_RESULTS)
    .doc(emailHash)
    .get();
  return snapshot.exists ? parseRound2Result(snapshot.data()) : null;
}

// Same warm-instance pattern as certificate recipients in data.ts: only valid
// records are kept (never "not found"), for 60 seconds, keyed by the 64-hex
// email hash a signed session carries. Concurrent misses share one read. Code
// issuance and code redemption always read Firestore directly.
const ROUND2_CACHE_TTL_MS = 60_000;
const ROUND2_CACHE_LIMIT = 500;
const round2Cache = new Map<
  string,
  { result: Round2Result; expires: number }
>();
const round2Reads = new Map<string, Promise<Round2Result | null>>();

/** Store a result that was just read from Firestore, e.g. inside the verify transaction. */
export function rememberRound2Result(
  emailHash: string,
  result: Round2Result,
  now = Date.now(),
) {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return;
  round2Cache.delete(emailHash);
  round2Cache.set(emailHash, { result, expires: now + ROUND2_CACHE_TTL_MS });
  if (round2Cache.size > ROUND2_CACHE_LIMIT) {
    const oldest = round2Cache.keys().next().value;
    if (oldest !== undefined) round2Cache.delete(oldest);
  }
}

/** Round 2 lookup for signed-in reads (/me). */
export async function getCachedRound2Result(
  emailHash: string,
): Promise<Round2Result | null> {
  if (!/^[a-f0-9]{64}$/.test(emailHash)) return null;
  const cached = round2Cache.get(emailHash);
  if (cached && cached.expires > Date.now()) return cached.result;
  if (cached) round2Cache.delete(emailHash);
  const pending = round2Reads.get(emailHash);
  if (pending) return pending;
  const read = getRound2Result(emailHash)
    .then((result) => {
      if (result) rememberRound2Result(emailHash, result);
      return result;
    })
    .finally(() => {
      if (round2Reads.get(emailHash) === read) round2Reads.delete(emailHash);
    });
  round2Reads.set(emailHash, read);
  return read;
}

export function clearRound2Cache() {
  round2Cache.clear();
  round2Reads.clear();
}
