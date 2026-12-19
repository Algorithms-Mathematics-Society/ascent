/**
 * Sets the shared login of the check-in sheet at /admin-finals
 * (admin_config/finals_gate). Only a salted hash is stored.
 *
 * Usage (the password is always typed at a hidden prompt, never an argument):
 *   npm run checkin:login -- --commit --project <firebase-project-id> [--email <address>]
 *   npm run checkin:login -- --close --commit --project <firebase-project-id>
 *
 * Every run also replaces the signing secret, which signs every device out.
 * --close removes the login: nobody but administrators can open the sheet.
 */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  createGate,
  FINALS_GATE_PATH,
  FINALS_PASSWORD_MIN,
  normalizeLoginEmail,
  normalizePassword,
} from "../src/lib/finalsGate";
import { initDb } from "./import-finalist-checkin";
import { assertProject } from "./import-round2-results";

const DEFAULT_EMAIL = "team@amshq.in";

type CliOptions = { email: string; commit: boolean; close: boolean; project?: string };

export function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = { email: DEFAULT_EMAIL, commit: false, close: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--commit") options.commit = true;
    else if (arg === "--close") options.close = true;
    else if (arg === "--project" || arg === "--email") {
      const value = argv[++i];
      if (value === undefined || value.startsWith("--")) throw new Error(`${arg} needs a value.`);
      if (arg === "--project") options.project = value;
      else {
        const email = normalizeLoginEmail(value);
        if (!email) throw new Error("--email is not a valid address.");
        options.email = email;
      }
    } else {
      // Not echoed: it may be a password typed in the wrong place.
      throw new Error("Unknown argument. The password is only accepted at the prompt.");
    }
  }
  return options;
}

export function checkPassword(first: string, second: string): string {
  const password = normalizePassword(first);
  if (!password || password.length < FINALS_PASSWORD_MIN)
    throw new Error(`The password needs at least ${FINALS_PASSWORD_MIN} characters.`);
  if (password !== normalizePassword(second)) throw new Error("The two passwords do not match.");
  return password;
}

/** Reads lines from the terminal without showing them. */
async function readHidden(prompts: string[]): Promise<string[]> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Error("Run this in a terminal: the password is typed at a prompt.");
  const answers: string[] = [];
  let line = "";
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdout.write(prompts[0]);
  try {
    for await (const chunk of stdin) {
      for (const char of String(chunk)) {
        if (char === "\u0003" || char === "\u0004") throw new Error("Cancelled. Nothing was changed.");
        if (char === "\r" || char === "\n") {
          stdout.write("\n");
          answers.push(line);
          line = "";
          if (answers.length === prompts.length) return answers;
          stdout.write(prompts[answers.length]);
        } else if (char === "\u007f" || char === "\b") line = line.slice(0, -1);
        else line += char;
      }
    }
    throw new Error("Cancelled. Nothing was changed.");
  } finally {
    stdin.setRawMode(false);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.commit) {
    console.log(
      `Dry run only: this would ${options.close ? "close the check-in login" : `set the check-in login for ${options.email}`}. Re-run with --commit --project <id>.`,
    );
    return;
  }
  assertProject(options, process.env.FIREBASE_PROJECT_ID);
  const { db, serverTimestamp, projectId, emulator } = await initDb();
  const target = `project ${projectId}${emulator ? " (EMULATOR)" : ""}`;
  const ref = db.collection(FINALS_GATE_PATH.collection).doc(FINALS_GATE_PATH.doc);
  if (options.close) {
    await ref.delete();
    console.log(`Check-in login closed in ${target}.`);
    return;
  }
  console.log(`Setting the check-in login for ${options.email} in ${target}.`);
  const [first, second] = await readHidden(["Password: ", "Again: "]);
  const gate = await createGate(options.email, checkPassword(first, second));
  await ref.set({ ...gate, updated_at: serverTimestamp() });
  console.log("Saved. Every device must sign in again.");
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
