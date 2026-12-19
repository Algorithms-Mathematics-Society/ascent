import { afterAll, beforeAll, describe, it } from "vitest";
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc } from "firebase/firestore";

let environment: RulesTestEnvironment;
beforeAll(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("These privacy tests require FIRESTORE_EMULATOR_HOST.");
  const [hostname, port] = host.split(":");
  environment = await initializeTestEnvironment({
    projectId: "demo-ascent-r2-review",
    firestore: { host: hostname, port: Number(port), rules: readFileSync("firestore.rules", "utf8") },
  });
});
afterAll(async () => { await environment?.cleanup(); });

describe.each(["round2_results", "round2_certificate_recipients", "finalist_card_recipients", "certificate_organizers", "certificate_preview_assets", "certificate_file_chunks", "finalist_checkins", "finalist_checkins/01/history", "_rate_limits_finals_gate"])("%s stays server-only", name => {
  it("denies reads, listing, writes, and deletion to anonymous, signed-in, and admin clients", async () => {
    await environment.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), name, "fixture"), { private: true });
    });
    for (const context of [environment.unauthenticatedContext(), environment.authenticatedContext("participant"), environment.authenticatedContext("admin", { admin: true })]) {
      const db = context.firestore();
      await assertFails(getDoc(doc(db, name, "fixture")));
      await assertFails(getDocs(collection(db, name)));
      await assertFails(setDoc(doc(db, name, "fixture"), { private: false }));
      await assertFails(deleteDoc(doc(db, name, "fixture")));
    }
  });
});
