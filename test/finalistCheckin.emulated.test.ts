/** Runs through `npm run test:concurrency` against a local Firestore emulator only. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Firestore as CloudFirestore, FieldValue as CloudFieldValue } from "@google-cloud/firestore";
import { NextRequest } from "next/server";
import type { Firestore } from "firebase-admin/firestore";

const PROJECT = vi.hoisted(() => {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "")) {
    throw new Error("Check-in emulator tests require a local Firestore emulator.");
  }
  process.env.FIREBASE_PROJECT_ID = "demo-ascent-concurrency";
  process.env.GCP_PROJECT_NUMBER = "";
  return "demo-ascent-concurrency";
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/adminAuth", () => ({ verifyAdminSessionValue: async () => null }));

import { syncRoster, type RosterEntry } from "../scripts/import-finalist-checkin";

const roster: RosterEntry[] = [1, 2, 3].map((number) => ({ number, name: `Person ${number}`, tee: number === 1 ? null : "M", tentative: number === 3 }));
const actor = (sid: string) => ({ email: "desk@example.test", via: "finals" as const, sid, uid: null });
const id = (index: number) => `request-${String(index).padStart(16, "0")}`;

// Production (Vercel) uses @google-cloud/firestore, local runs use firebase-admin.
describe.each(["firebase-admin", "@google-cloud/firestore"])("check-in on %s", (flavour) => {
  async function load() {
    vi.resetModules();
    if (flavour === "firebase-admin") vi.doUnmock("@/lib/firebaseAdmin");
    else {
      const adminDb = new CloudFirestore({ projectId: PROJECT });
      vi.doMock("@/lib/firebaseAdmin", () => ({ adminDb, adminServerTimestamp: () => CloudFieldValue.serverTimestamp(), adminDeleteField: () => CloudFieldValue.delete() }));
    }
    const { adminDb, adminServerTimestamp } = await import("@/lib/firebaseAdmin");
    const data = await import("@/lib/finalistCheckinData");
    const sync = (commit: boolean, entries = roster) => syncRoster(adminDb as Firestore, adminServerTimestamp, entries, commit);
    return { adminDb, data, sync };
  }
  beforeEach(async () => {
    const result = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
    if (!result.ok) throw new Error("Could not clear isolated emulator project.");
  });

  it("keeps concurrent marks of different steps, and one record for the same step", async () => {
    const { adminDb, data, sync } = await load();
    await sync(true);
    const steps = ["arrived", "goodies"] as const;
    await Promise.all([...steps, "goodies" as const, "arrived" as const].map((step, index) =>
      data.patchCheckin({ action: "mark", id: "01", step, value: true }, actor(`device-${index}`))));
    const { people: [first] } = await data.getFinalistCheckins();
    expect(Object.keys(first.marks).sort()).toEqual([...steps].sort());
    expect(first.marks.goodies).toEqual({ at: expect.stringMatching(/^\d{4}-.*Z$/), by: "desk@example.test" });
    const history = adminDb.collection("finalist_checkins").doc("01").collection("history");
    expect((await history.get()).size).toBe(5);
    const cleared = await data.patchCheckin({ action: "mark", id: "01", step: "goodies", value: false }, actor("device-9"));
    expect(cleared).toMatchObject({ kind: "ok", person: { marks: { arrived: {}, goodies: {} } } });
    expect(cleared.kind === "ok" && "goodies" in cleared.person.marks).toBe(false);
    expect((await history.get()).size).toBe(6);
  }, 60_000);

  it("gives concurrent adds their own numbers and repeats none", async () => {
    const { data, sync } = await load();
    await sync(true);
    const results = await Promise.all([0, 1, 2, 3, 0, 1].map((index) =>
      data.addCheckin({ name: `Added ${index}`, role: "attendee", tee: null, requestId: id(index) }, actor("device"))));
    const numbers = results.map((result) => (result.kind === "ok" ? result.person.number : null));
    expect(numbers[4]).toBe(numbers[0]); expect(numbers[5]).toBe(numbers[1]);
    expect([...new Set(numbers)].sort()).toEqual([4, 5, 6, 7]);
    expect((await data.getFinalistCheckins()).people).toHaveLength(7);
  }, 60_000);

  it("imports create-only: marks, tee edits and added people survive a rerun", async () => {
    const { data, sync } = await load();
    expect(await sync(false)).toMatchObject({ created: [], missing: ["01", "02", "03"] });
    expect(await data.getFinalistCheckins()).toEqual({ people: [], cursor: null });
    expect(await sync(true)).toMatchObject({ created: ["01", "02", "03"], kept: [] });
    await data.patchCheckin({ action: "mark", id: "01", step: "arrived", value: true }, actor("device"));
    await data.patchCheckin({ action: "details", id: "01", tee: "XL" }, actor("device"));
    await data.addCheckin({ name: "Added Person", role: "attendee", tee: "S", requestId: id(1) }, actor("device"));
    const { people: before } = await data.getFinalistCheckins();
    expect(await sync(true)).toEqual({ created: [], kept: ["01", "02", "03"], missing: [], differing: [{ id: "01", fields: ["tee"] }], addedOnTheDay: 1 });
    expect((await data.getFinalistCheckins()).people).toEqual(before);
  }, 60_000);

  it("gives a cursor that holds until another device writes", async () => {
    const { data, sync } = await load();
    await sync(true);
    expect((await data.getFinalistCheckins()).cursor).toBeNull();
    const settled = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      const { cursor } = await data.getFinalistCheckins();
      expect(cursor).toMatch(/^\d{2}:\d+\.\d+$/);
      expect(await data.checkinsUnchanged(cursor)).toBe(true);
      return cursor;
    };
    let cursor = await settled();
    await data.patchCheckin({ action: "mark", id: "02", step: "goodies", value: true }, actor("other"));
    expect(await data.checkinsUnchanged(cursor)).toBe(false);
    cursor = await settled();
    // A repeated mark writes nothing, so the cursor still holds.
    await data.patchCheckin({ action: "mark", id: "02", step: "goodies", value: true }, actor("third"));
    expect(await data.checkinsUnchanged(cursor)).toBe(true);
    const added = await data.addCheckin({ name: "Added Person", role: "attendee", tee: null, requestId: id(1) }, actor("other"));
    expect(await data.checkinsUnchanged(cursor)).toBe(false);
    cursor = await settled();
    expect(added.kind === "ok" && (await data.removeCheckin(added.person.id, actor("other"))).kind).toBe("removed");
    expect(await data.checkinsUnchanged(cursor)).toBe(false);
    expect(await data.checkinsUnchanged("nonsense")).toBe(false);
  }, 60_000);

  it("signs in a burst of devices, and holds the failure limit under contention", async () => {
    const { adminDb } = await load();
    const { createGate } = await import("../src/lib/finalsGate");
    const { POST } = await import("../src/app/api/admin-finals/session/route");
    await adminDb.doc("admin_config/finals_gate").set(await createGate("desk@example.test", "invented-for-tests"));
    const login = async (password: string) => (await POST(new NextRequest("https://ascent.test/api/admin-finals/session", {
      method: "POST", headers: { origin: "https://ascent.test", "content-type": "application/json", "x-ascent-finals": "1", "x-forwarded-for": "203.0.113.5" },
      body: JSON.stringify({ email: "desk@example.test", password }),
    }))).status;
    expect(await Promise.all(Array.from({ length: 8 }, () => login("invented-for-tests")))).toEqual(Array(8).fill(200));
    const slots = async () => (await adminDb.collection("_rate_limits_finals_gate").get()).docs.map((doc) => doc.data().timestamps.length);
    expect(await slots()).toEqual([0, 0]);
    const guesses: number[] = [];
    for (let round = 0; round < 3; round++) guesses.push(...await Promise.all(Array.from({ length: 6 }, () => login("wrong-password"))));
    expect(guesses.filter((status) => status === 401).length).toBeLessThanOrEqual(10);
    expect(await login("invented-for-tests")).toBe(429);
  }, 120_000);
});
