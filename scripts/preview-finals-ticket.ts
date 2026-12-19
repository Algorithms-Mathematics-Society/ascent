/**
 * Renders sample finals tickets to look at, without touching Firestore or
 * sending anything. The codes are fake, so a preview can never be scanned in.
 *
 *   npx tsx scripts/preview-finals-ticket.ts [outputDir]
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { FINALS_EVENT, renderTicket } from "../src/lib/tickets/pdf";
import type { CheckinRole } from "../src/lib/finalistCheckin";

const SAMPLES: { id: string; name: string; role: CheckinRole }[] = [
  { id: "07", name: "Krishna Sai Shishir Vuppala", role: "finalist" },
  { id: "26", name: "Awwab Sajid Wadekar", role: "attendee" },
  { id: "31", name: "Mariam Abdel-Rahman Oyelaran-Oyeyinka", role: "finalist" },
];

async function main() {
  const out = path.resolve(process.argv[2] ?? "ticket-previews");
  await mkdir(out, { recursive: true });
  for (const sample of SAMPLES) {
    const pdf = await renderTicket(
      { ...sample, code: `A26-${sample.id}-SAMPLE2QRT`.slice(0, 18) },
      FINALS_EVENT,
    );
    const file = path.join(out, `ticket-${sample.id}-${sample.role}.pdf`);
    await writeFile(file, pdf);
    console.log(`  ${file}  ${pdf.byteLength.toLocaleString()} bytes`);
  }
  console.log("\nThese are previews: the codes are not signed and will not scan in.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
