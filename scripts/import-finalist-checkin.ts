/**
 * Loads the finalist roster into Firestore (finalist_checkins/{number}) for
 * the check-in sheet at /admin-finals.
 *
 * Usage (dry run is the default, nothing is written):
 *   npm run checkin:import -- [--file <json>]
 *   npm run checkin:import -- --commit --project <firebase-project-id> [--verify]
 *   npm run checkin:import -- --verify --project <firebase-project-id>
 *
 * Create-only: a person who already exists is kept exactly as they are, so a
 * rerun never resets marks, tee edits or people added on the day.
 * The roster file holds personal data and stays local (git-ignored).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Firestore } from "firebase-admin/firestore";
import {
  CHECKIN_MAX_PEOPLE,
  checkinId,
  cleanPersonName,
  parseTee,
  type TeeSize,
} from "../src/lib/finalistCheckin";
import { assertProject } from "./import-round2-results";

const COLLECTION = "finalist_checkins";

export type RosterEntry = {
  number: number;
  name: string;
  tee: TeeSize | null;
  tentative: boolean;
};

/** Validates everything before anything is written. Returned in number order. */
export function parseRoster(source: string): RosterEntry[] {
  const rows = JSON.parse(source) as unknown;
  if (!Array.isArray(rows) || !rows.length) throw new Error("The roster must be a non-empty list.");
  if (rows.length > CHECKIN_MAX_PEOPLE)
    throw new Error(`The roster has more than ${CHECKIN_MAX_PEOPLE} people.`);
  const entries = rows.map((row: Record<string, unknown> | null, index): RosterEntry => {
    const where = `Row ${index + 1}`;
    const number = row?.number;
    if (typeof number !== "number" || !Number.isInteger(number) || number < 1)
      throw new Error(`${where}: number must be a positive integer.`);
    const name = cleanPersonName(row?.name);
    if (!name) throw new Error(`${where}: name is missing or not valid.`);
    const tee = parseTee(row?.tee);
    if (tee === undefined) throw new Error(`${where}: tee must be a known size or null.`);
    if (typeof row?.tentative !== "boolean")
      throw new Error(`${where}: tentative must be true or false.`);
    return { number, name, tee, tentative: row.tentative };
  });
  entries.sort((left, right) => left.number - right.number);
  entries.forEach((entry, index) => {
    if (entry.number !== index + 1)
      throw new Error("Numbers must be unique and run from 1 without gaps.");
  });
  return entries;
}

export type RosterReport = {
  created: string[];
  kept: string[];
  /** Existing people who differ from the file, with the field names. Never overwritten. */
  differing: { id: string; fields: string[] }[];
  missing: string[];
  addedOnTheDay: number;
};

/** Creates what is missing when `commit` is set, and only reads otherwise. */
export async function syncRoster(
  db: Firestore,
  serverTimestamp: () => unknown,
  roster: RosterEntry[],
  commit: boolean,
): Promise<RosterReport> {
  const collection = db.collection(COLLECTION);
  const stored = new Map((await collection.get()).docs.map((doc) => [doc.id, doc.data()]));
  const report: RosterReport = { created: [], kept: [], differing: [], missing: [], addedOnTheDay: 0 };
  const batch = db.batch();
  for (const entry of roster) {
    const id = checkinId(entry.number);
    const existing = stored.get(id);
    if (!existing) {
      report[commit ? "created" : "missing"].push(id);
      // create, not set: if someone else wrote it meanwhile, the whole batch fails.
      batch.create(collection.doc(id), {
        ...entry,
        added: false,
        marks: {},
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      continue;
    }
    report.kept.push(id);
    const expected = { ...entry, added: false };
    const fields = (Object.keys(expected) as (keyof typeof expected)[]).filter(
      (field) => (existing[field] ?? null) !== expected[field],
    );
    if (fields.length) report.differing.push({ id, fields });
  }
  const ids = new Set(roster.map((entry) => checkinId(entry.number)));
  report.addedOnTheDay = [...stored].filter(([id, data]) => !ids.has(id) && data.added === true).length;
  if (report.created.length) await batch.commit();
  return report;
}

type CliOptions = { file: string; commit: boolean; verify: boolean; project?: string };

export function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    file: resolve(process.cwd(), "finals-email", "finalist-checkin-roster.json"),
    commit: false,
    verify: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined || next.startsWith("--")) throw new Error(`${arg} needs a value.`);
      return next;
    };
    if (arg === "--file") options.file = resolve(value());
    else if (arg === "--project") options.project = value();
    else if (arg === "--commit") options.commit = true;
    else if (arg === "--dry-run") options.commit = false;
    else if (arg === "--verify") options.verify = true;
    else throw new Error(`Unknown argument ${arg}.`);
  }
  return options;
}

export async function initDb() {
  const { initializeApp, cert, getApps } = await import("firebase-admin/app");
  const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is not set.");
  const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  if (!getApps().length) {
    if (emulator) initializeApp({ projectId });
    else {
      const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
      const privateKey = (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n");
      if (!clientEmail || !privateKey)
        throw new Error(
          "FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY are required outside the emulator.",
        );
      initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });
    }
  }
  return { db: getFirestore(), serverTimestamp: () => FieldValue.serverTimestamp(), projectId, emulator };
}

function printReport(report: RosterReport) {
  console.log(
    `${report.created.length} created, ${report.kept.length} kept, ${report.missing.length} missing, ${report.addedOnTheDay} added on the day.`,
  );
  for (const { id, fields } of report.differing)
    console.log(`${id}  kept, differs from the file: ${fields.join(", ")}`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const roster = parseRoster(readFileSync(options.file, "utf8"));
  for (const entry of roster)
    console.log(
      `${checkinId(entry.number)}  ${entry.name}  ${entry.tee ?? "not given"}${entry.tentative ? "  tentative" : ""}`,
    );
  console.log(`\n${roster.length} people in the file.`);
  if (!options.commit && !options.verify) {
    console.log("Dry run only. Re-run with --commit --project <id> to write.");
    return;
  }
  assertProject(options, process.env.FIREBASE_PROJECT_ID);
  const { db, serverTimestamp, projectId, emulator } = await initDb();
  const target = `project ${projectId}${emulator ? " (EMULATOR)" : ""}`;
  if (options.commit) {
    console.log(`\nWriting to ${target}.`);
    printReport(await syncRoster(db, serverTimestamp, roster, true));
  }
  if (options.verify) {
    console.log(`\nVerifying ${target}.`);
    const report = await syncRoster(db, serverTimestamp, roster, false);
    printReport(report);
    // Tee edits are expected on the day. A missing or different person is not.
    const wrong = report.differing.filter(({ fields }) => fields.some((field) => field !== "tee"));
    console.log(report.missing.length || wrong.length ? "Verify: FAIL" : "Verify: OK");
    if (report.missing.length || wrong.length) process.exitCode = 1;
  }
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
