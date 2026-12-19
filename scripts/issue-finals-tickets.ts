/**
 * Issues finals tickets: one signed PDF each, emailed to its holder.
 *
 *   npm run tickets:issue -- --recipients <json>
 *   npm run tickets:issue -- --recipients <json> --only a@b.test --commit --project <id>
 *   npm run tickets:issue -- --recipients <json> --commit --project <id>
 *
 * Dry run is the default and sends nothing. It still signs and renders every
 * ticket, so the only thing --commit adds is the sending: if the dry run is
 * clean, the real one cannot fail differently.
 *
 * --only sends to a single address, whoever the ticket is for. That is how the
 * batch gets checked by a human before thirty people receive it.
 *
 * The roster lives in Firestore; the addresses do not, so they come from a
 * local file that stays out of git:
 *
 *   [{ "name": "Asha Example", "email": "asha@example.test" }]
 *
 * Matching is by name, normalised for case and spacing. Anyone on the roster
 * with no address, and any address matching nobody, is reported and nothing is
 * sent for them -- a ticket quietly not issued is worse than a loud refusal.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Resend } from "resend";
import { CHECKIN_ROLE_LABEL, type CheckinPerson } from "../src/lib/finalistCheckin";
import { getFinalistCheckins } from "../src/lib/finalistCheckinData";
import { getEmailConfig } from "../src/lib/email/resend";
import { signTicket } from "../src/lib/tickets/secret";
import { FINALS_EVENT, renderTicket } from "../src/lib/tickets/pdf";
import { ticketEmail } from "../src/lib/tickets/email";
import { assertProject } from "./import-round2-results";

type Recipient = { name: string; email: string };

const key = (name: string) => name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

function parseRecipients(source: string): Recipient[] {
  const rows = JSON.parse(source) as unknown;
  if (!Array.isArray(rows) || !rows.length) throw new Error("The recipients file must be a non-empty list.");
  return rows.map((row: Record<string, unknown> | null, index) => {
    const name = typeof row?.name === "string" ? row.name.trim() : "";
    const email = typeof row?.email === "string" ? row.email.trim() : "";
    if (!name || !email.includes("@")) throw new Error(`Row ${index + 1}: needs a name and an email.`);
    return { name, email };
  });
}

function argument(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  return index > -1 ? (process.argv[index + 1] ?? null) : null;
}

async function main() {
  const commit = process.argv.includes("--commit");
  const only = argument("--only");
  const recipientsFile = argument("--recipients");
  const outputDir = path.resolve(argument("--out") ?? "finals-tickets");
  if (!recipientsFile) throw new Error("Pass --recipients <json>.");
  // Same interlock the import scripts use: sending is as irreversible as a
  // write, so the project has to be named out loud.
  if (commit) {
    assertProject({ project: argument("--project") ?? undefined }, process.env.FIREBASE_PROJECT_ID);
  }

  const recipients = parseRecipients(await readFile(path.resolve(recipientsFile), "utf8"));
  const byName = new Map(recipients.map((entry) => [key(entry.name), entry]));

  const { people } = await getFinalistCheckins();
  if (!people.length) throw new Error("The check-in roster is empty. Import it first.");

  const matched: { person: CheckinPerson; recipient: Recipient }[] = [];
  const noEmail: CheckinPerson[] = [];
  for (const person of people) {
    const recipient = byName.get(key(person.name));
    if (recipient) matched.push({ person, recipient });
    else noEmail.push(person);
  }
  const onRoster = new Set(people.map((person) => key(person.name)));
  const unmatched = recipients.filter((entry) => !onRoster.has(key(entry.name)));

  console.log(`Roster ${people.length} · with an address ${matched.length} · without ${noEmail.length}`);
  for (const person of noEmail) console.log(`  no address: ${person.id} ${person.name}`);
  for (const entry of unmatched) console.log(`  on no roster row: ${entry.name} <${entry.email}>`);

  const config = getEmailConfig();
  if (commit && !config) throw new Error("RESEND_API_KEY and RESEND_FROM_EMAIL are not set.");
  const resend = commit && config ? new Resend(config.apiKey) : null;

  await mkdir(outputDir, { recursive: true });
  let sent = 0;
  for (const { person, recipient } of matched) {
    const code = await signTicket(person.id);
    const pdf = await renderTicket(
      { id: person.id, name: person.name, role: person.role, code },
      FINALS_EVENT,
    );
    const filename = `ascent-final-ticket-${person.id}.pdf`;
    await writeFile(path.join(outputDir, filename), pdf);

    const to = only ?? recipient.email;
    const label = `${person.id} ${person.name} (${CHECKIN_ROLE_LABEL[person.role]}) -> ${to}`;
    if (!resend || !config) {
      console.log(`  would send: ${label}`);
      continue;
    }
    const message = ticketEmail(person, FINALS_EVENT);
    const { error } = await resend.emails.send(
      {
        from: config.from,
        to,
        replyTo: config.replyTo,
        subject: message.subject,
        text: message.text,
        html: message.html,
        attachments: [{ filename, content: Buffer.from(pdf).toString("base64") }],
      },
      // Keyed by person and destination, so a rerun after a crash does not
      // send a second copy, but a --only test does not block the real send.
      { idempotencyKey: `finals-ticket-${person.id}-${key(to)}` },
    );
    if (error) {
      console.error(`  FAILED  ${label}: ${error.message}`);
      continue;
    }
    sent += 1;
    console.log(`  sent: ${label}`);
    if (only) break; // One test message is the point; do not send thirty.
  }

  console.log(
    commit
      ? `\nSent ${sent}. PDFs in ${outputDir}.`
      : `\nDry run: nothing was sent. ${matched.length} PDFs in ${outputDir}. Add --commit to send.`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
