/**
 * Imports Ascent '26 Round 2 individual results into Firestore
 * (round2_results/{emailHash}) for the results portal at /certificate.
 *
 * Usage (dry run is the default, nothing is written):
 *   npm run results:import-round2 -- [--csv <path>] [--emails <json>]
 *   npm run results:import-round2 -- --commit --project <firebase-project-id> [--verify]
 *   npm run results:import-round2 -- --verify --project <firebase-project-id>
 *
 * Inputs stay local. Emails are never printed, only masked (a***@domain).
 * The CSV columns `summary` (coaching feedback) and `circumstance` (staff
 * notes) are never read into a document.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  ROUND2_OUTCOMES,
  round2Standing,
  type Round2Outcome,
  type Round2Standing,
} from "../src/lib/certificates/shared";
import { normalizeEmail } from "../src/lib/validators";
import {
  cleanName,
  csvRecords,
  EDITION,
  emailHash,
  groupsOf,
  maskEmail,
} from "./import-certificates";

export const ROUND = 2;
export const ROUND2_COLLECTION = "round2_results";
/** Firestore caps a write batch at 500 operations. */
const BATCH_SIZE = 400;
const REQUIRED_COLUMNS = [
  "rank",
  "name",
  "team",
  "part",
  "result",
  "checks",
  "score",
] as const;

// ---------------------------------------------------------------------------
// Pure helpers (unit tested in test/importRound2Results.test.ts)
// ---------------------------------------------------------------------------

/** CSV `result` to stored outcome. Unknown values throw. */
export function parseOutcome(value: string): Round2Outcome {
  const outcome = value.trim().toLowerCase().replace(/\s+/g, "_");
  if (!(ROUND2_OUTCOMES as readonly string[]).includes(outcome))
    throw new Error(`unknown result "${value}"`);
  return outcome as Round2Outcome;
}

/** "19/19" to { passed: 19, total: 19 }; "-" (or empty) to nulls. Anything else throws. */
export function parseChecks(value: string): {
  passed: number | null;
  total: number | null;
} {
  const text = value.trim();
  if (text === "-" || text === "") return { passed: null, total: null };
  const match = /^(\d{1,4})\s*\/\s*(\d{1,4})$/.exec(text);
  if (!match) throw new Error(`checks "${value}" do not parse`);
  const passed = Number(match[1]);
  const total = Number(match[2]);
  if (total < 1 || passed > total)
    throw new Error(`checks "${value}" are out of range`);
  return { passed, total };
}

export function parseScore(value: string): number {
  const text = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(text))
    throw new Error(`score "${value}" is not a number`);
  const score = Number(text);
  if (!Number.isFinite(score))
    throw new Error(`score "${value}" is not finite`);
  return score;
}

function parsePart(value: string): number {
  if (!/^[1-4]$/.test(value.trim()))
    throw new Error(`part "${value}" must be 1 to 4`);
  return Number(value.trim());
}

/** { "<rank>": "<email>" }, every value a valid address. Returns rank to normalized email. */
export function parseEmails(source: string): Map<number, string> {
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    throw new Error("Emails file is not valid JSON.");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error(
      'Emails file must be an object of { "<rank>": "<email>" }.',
    );
  const emails = new Map<number, string>();
  for (const [key, value] of Object.entries(raw)) {
    if (!/^[1-9]\d*$/.test(key))
      throw new Error(`Emails file: "${key}" is not a rank.`);
    const email = normalizeEmail(typeof value === "string" ? value : "");
    if (!email.valid || !email.normalized)
      throw new Error(`Emails file: rank ${key} has no valid email.`);
    emails.set(Number(key), email.normalized);
  }
  return emails;
}

export type Round2Entry = {
  rank: number;
  name: string;
  team: string;
  part: number;
  outcome: Round2Outcome;
  checksPassed: number | null;
  checksTotal: number | null;
  score: number;
  standing: Round2Standing;
  email: string;
  hash: string;
};

/**
 * Validates everything and throws one error listing every problem: ranks
 * contiguous from 1, one valid and unique email per rank, known outcomes,
 * parseable checks, finite scores.
 */
export function buildRound2Plan(input: {
  csvSource: string;
  emailsSource: string;
}): Round2Entry[] {
  const records = csvRecords(input.csvSource, REQUIRED_COLUMNS);
  const emails = parseEmails(input.emailsSource);
  const problems: string[] = [];
  const entries: Round2Entry[] = [];
  if (!records.length) problems.push("The CSV has no rows.");
  records.forEach((record, index) => {
    const row = `row ${index + 2}`;
    const expected = index + 1;
    if (record.rank !== String(expected)) {
      problems.push(
        `${row}: rank "${record.rank}" breaks the contiguous order (expected ${expected}).`,
      );
      return;
    }
    const rank = expected;
    try {
      const name = cleanName(record.name);
      const team = cleanName(record.team);
      if (!name || name.length > 200)
        throw new Error("name is empty or too long");
      if (!team || team.length > 200)
        throw new Error("team is empty or too long");
      const checks = parseChecks(record.checks);
      const email = emails.get(rank);
      if (!email) throw new Error("no email in the emails file");
      entries.push({
        rank,
        name,
        team,
        part: parsePart(record.part),
        outcome: parseOutcome(record.result),
        checksPassed: checks.passed,
        checksTotal: checks.total,
        score: parseScore(record.score),
        standing: round2Standing(rank),
        email,
        hash: emailHash(email),
      });
    } catch (error) {
      problems.push(
        `rank ${rank}: ${error instanceof Error ? error.message : String(error)}.`,
      );
    }
  });
  for (const rank of emails.keys()) {
    if (rank > records.length)
      problems.push(`Emails file: rank ${rank} has no CSV row.`);
  }
  const seen = new Map<string, number>();
  for (const entry of entries) {
    const other = seen.get(entry.email);
    if (other !== undefined)
      problems.push(
        `ranks ${other} and ${entry.rank} share the email ${maskEmail(entry.email)}.`,
      );
    else seen.set(entry.email, entry.rank);
  }
  if (problems.length)
    throw new Error(
      `Round 2 import aborted, ${problems.length} problem(s):\n  ${problems.join("\n  ")}`,
    );
  return entries;
}

export type Round2Doc = {
  edition: typeof EDITION;
  round: typeof ROUND;
  rank: number;
  total: number;
  name: string;
  team: string;
  part: number;
  outcome: Round2Outcome;
  checks_passed: number | null;
  checks_total: number | null;
  score: number;
  standing: Round2Standing;
};

/** The stored document, without imported_at (added at write time). */
export function round2Doc(entry: Round2Entry, total: number): Round2Doc {
  return {
    edition: EDITION,
    round: ROUND,
    rank: entry.rank,
    total,
    name: entry.name,
    team: entry.team,
    part: entry.part,
    outcome: entry.outcome,
    checks_passed: entry.checksPassed,
    checks_total: entry.checksTotal,
    score: entry.score,
    standing: entry.standing,
  };
}

/** Field names that differ between a stored document and the expected one. */
export function round2DocDifferences(
  stored: Record<string, unknown> | undefined,
  expected: Round2Doc,
): string[] {
  if (!stored) return ["missing"];
  const fields = Object.keys(expected) as (keyof Round2Doc)[];
  const differences: string[] = fields.filter(
    (key) => stored[key] !== expected[key],
  );
  const allowed = new Set<string>([...fields, "imported_at"]);
  for (const key of Object.keys(stored))
    if (!allowed.has(key)) differences.push(`unexpected field ${key}`);
  return differences;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

type CliOptions = {
  csv: string;
  emails: string;
  commit: boolean;
  verify: boolean;
  project?: string;
};

export function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    csv: resolve(process.cwd(), "finals-email", "round2-final-ranking.csv"),
    emails: resolve(process.cwd(), "finals-email", "round2-emails-final.json"),
    commit: false,
    verify: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined || next.startsWith("--"))
        throw new Error(`${arg} needs a value.`);
      return next;
    };
    switch (arg) {
      case "--csv":
        options.csv = resolve(value());
        break;
      case "--emails":
        options.emails = resolve(value());
        break;
      case "--project":
        options.project = value();
        break;
      case "--commit":
        options.commit = true;
        break;
      case "--dry-run":
        options.commit = false;
        break;
      case "--verify":
        options.verify = true;
        break;
      default:
        throw new Error(`Unknown argument ${arg}.`);
    }
  }
  return options;
}

async function initDb() {
  const { initializeApp, cert, getApps } = await import("firebase-admin/app");
  const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is not set.");
  const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  if (!getApps().length) {
    if (emulator) initializeApp({ projectId });
    else {
      const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
      const privateKey = (process.env.FIREBASE_PRIVATE_KEY || "").replace(
        /\\n/g,
        "\n",
      );
      if (!clientEmail || !privateKey)
        throw new Error(
          "FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY are required outside the emulator.",
        );
      initializeApp({
        credential: cert({ projectId, clientEmail, privateKey }),
        projectId,
      });
    }
  }
  return {
    db: getFirestore(),
    serverTimestamp: () => FieldValue.serverTimestamp(),
    projectId,
    emulator,
  };
}

function pad(value: string | number, width: number, right = false) {
  const text = String(value);
  return right ? text.padStart(width) : text.padEnd(width);
}

function printPlan(plan: Round2Entry[]) {
  for (const entry of plan) {
    console.log(
      `rank ${pad(entry.rank, 3, true)}  ${pad(entry.name.slice(0, 30), 30)} ${pad(entry.team.slice(0, 24), 24)} ${pad(entry.standing, 11)} ${pad(entry.outcome, 13)} ${maskEmail(entry.email)}`,
    );
  }
  const count = (standing: Round2Standing) =>
    plan.filter((entry) => entry.standing === standing).length;
  console.log(
    `\n${plan.length} result(s): ${count("finalist")} finalist, ${count("reserve")} reserve, ${count("participant")} participant.`,
  );
}

async function commitPlan(plan: Round2Entry[], options: CliOptions) {
  assertProject(options, process.env.FIREBASE_PROJECT_ID);
  const { db, serverTimestamp, projectId, emulator } = await initDb();
  console.log(
    `\nWriting to project ${projectId}${emulator ? " (EMULATOR)" : ""}.`,
  );
  const collection = db.collection(ROUND2_COLLECTION);
  for (const group of groupsOf(plan, BATCH_SIZE)) {
    const batch = db.batch();
    for (const entry of group)
      batch.set(collection.doc(entry.hash), {
        ...round2Doc(entry, plan.length),
        imported_at: serverTimestamp(),
      });
    await batch.commit();
  }
  // Only after every new document is written: remove Round 2 documents from
  // an earlier import whose email is no longer in the set.
  const keep = new Set(plan.map((entry) => entry.hash));
  const existing = await collection.where("round", "==", ROUND).where("edition", "==", EDITION).select().get();
  const stale = existing.docs.filter((snap) => !keep.has(snap.id));
  for (const group of groupsOf(stale, BATCH_SIZE)) {
    const batch = db.batch();
    for (const snap of group) batch.delete(snap.ref);
    await batch.commit();
  }
  console.log(
    `Commit done: ${plan.length} result doc(s) written, ${stale.length} stale doc(s) removed.`,
  );
}

export function assertProject(options: Pick<CliOptions, "project">, projectId: string | undefined) {
  if (!projectId || options.project !== projectId)
    throw new Error("--project must equal FIREBASE_PROJECT_ID.");
}

async function verifyPlan(plan: Round2Entry[], options: CliOptions): Promise<boolean> {
  assertProject(options, process.env.FIREBASE_PROJECT_ID);
  const { db, projectId, emulator } = await initDb();
  console.log(
    `\nVerifying project ${projectId}${emulator ? " (EMULATOR)" : ""}.`,
  );
  const collection = db.collection(ROUND2_COLLECTION);
  let failed = 0;
  for (const group of groupsOf(plan, BATCH_SIZE)) {
    const snaps = await db.getAll(
      ...group.map((entry) => collection.doc(entry.hash)),
    );
    snaps.forEach((snap, index) => {
      const entry = group[index];
      const differences = round2DocDifferences(
        snap.exists ? snap.data() : undefined,
        round2Doc(entry, plan.length),
      );
      if (differences.length) {
        failed++;
        console.log(
          `rank ${pad(entry.rank, 3, true)}  FAIL: ${differences.join(", ")}`,
        );
      }
    });
  }
  const stored = await collection.where("round", "==", ROUND).where("edition", "==", EDITION).select().get();
  const keep = new Set(plan.map((entry) => entry.hash));
  const extra = stored.docs.filter((snap) => !keep.has(snap.id)).length;
  console.log(
    `Verify: ${plan.length - failed} OK, ${failed} FAIL, ${extra} unexpected Round 2 doc(s).`,
  );
  return failed === 0 && extra === 0;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const plan = buildRound2Plan({
    csvSource: readFileSync(options.csv, "utf8"),
    emailsSource: readFileSync(options.emails, "utf8"),
  });
  printPlan(plan);
  if (options.commit) await commitPlan(plan, options);
  else if (!options.verify)
    console.log(
      "\nDry run only. Re-run with --commit --project <id> to write.",
    );
  if (options.verify && !(await verifyPlan(plan, options))) process.exitCode = 1;
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
