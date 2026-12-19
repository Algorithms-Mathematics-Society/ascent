import "server-only";

import { randomUUID } from "node:crypto";
import {
  CHECKIN_MAX_PEOPLE,
  CHECKIN_STEPS,
  checkinId,
  parseRole,
  parseTee,
  type CheckinStep,
  type CheckinAdd,
  type CheckinPatch,
  type CheckinPerson,
} from "@/lib/finalistCheckin";
import { adminDb, adminDeleteField, adminServerTimestamp } from "@/lib/firebaseAdmin";
import type { FinalsActor } from "@/lib/finalsAccess";

/**
 * One document per person, id "01" and up, with a `history` subcollection.
 * People who are removed stay as documents flagged `removed`: their history
 * survives, and their number is never reused, so a late retry from another
 * phone can never land on a different person.
 */
export const CHECKIN_COLLECTION = "finalist_checkins";

type Data = Record<string, unknown>;

export type CheckinResult =
  | { kind: "ok"; person: CheckinPerson }
  | { kind: "not_found" }
  | { kind: "refused"; error: string };

const collection = () => adminDb.collection(CHECKIN_COLLECTION);

function toIso(value: unknown): string | null {
  const date = (value as { toDate?: () => Date } | null | undefined)?.toDate?.();
  return date ? date.toISOString() : null;
}

function storedMarks(data: Data): Record<string, Data | undefined> {
  return data.marks && typeof data.marks === "object"
    ? (data.marks as Record<string, Data | undefined>)
    : {};
}

function serialise(id: string, data: Data): CheckinPerson {
  const stored = storedMarks(data);
  const marks: CheckinPerson["marks"] = {};
  for (const step of CHECKIN_STEPS) {
    const mark = stored[step];
    if (mark) marks[step] = { at: toIso(mark.at), by: String(mark.by ?? "Unknown") };
  }
  return {
    id,
    number: Number(data.number),
    name: String(data.name ?? ""),
    role: parseRole(data.role),
    tee: parseTee(data.tee) ?? null,
    tentative: data.tentative === true,
    added: data.added === true,
    marks,
  };
}

type Stamp = { seconds: number; nanoseconds: number };

function stampOf(value: unknown): Stamp | null {
  const stamp = value as Partial<Stamp> | null | undefined;
  return typeof stamp?.seconds === "number" && typeof stamp.nanoseconds === "number"
    ? { seconds: stamp.seconds, nanoseconds: stamp.nanoseconds }
    : null;
}

const cursorOf = (id: string, stamp: Stamp) => `${id}:${stamp.seconds}.${stamp.nanoseconds}`;

/**
 * `updated_at` is set when the server handles a write, slightly before that
 * write becomes visible, so two close writes can appear out of order. Until
 * the newest one is this old no cursor is given, and the next poll reads the
 * whole list again instead of trusting it.
 */
const CURSOR_SETTLE_SECONDS = 3;

/** The cursor comes from the very documents that were read, removed ones included. */
export async function getFinalistCheckins(): Promise<{
  people: CheckinPerson[];
  cursor: string | null;
}> {
  const snapshot = await collection().get();
  let newest: { id: string; stamp: Stamp } | null = null;
  for (const doc of snapshot.docs) {
    const stamp = stampOf(doc.data().updated_at);
    if (!stamp) continue;
    const order = newest
      ? stamp.seconds - newest.stamp.seconds ||
        stamp.nanoseconds - newest.stamp.nanoseconds ||
        (doc.id > newest.id ? 1 : -1)
      : 1;
    if (order > 0) newest = { id: doc.id, stamp };
  }
  const settled =
    newest && snapshot.readTime.seconds - newest.stamp.seconds > CURSOR_SETTLE_SECONDS;
  return {
    people: snapshot.docs
      .filter((doc) => doc.data().removed !== true)
      .map((doc) => serialise(doc.id, doc.data()))
      .sort((left, right) => left.number - right.number),
    cursor: newest && settled ? cursorOf(newest.id, newest.stamp) : null,
  };
}

/** One document read. Anything unexpected about the cursor counts as a change. */
export async function checkinsUnchanged(cursor: string | null): Promise<boolean> {
  if (!cursor || !/^\d{2}:\d{1,12}\.\d{1,9}$/.test(cursor)) return false;
  const { docs } = await collection().orderBy("updated_at", "desc").limit(1).get();
  const stamp = stampOf(docs[0]?.data().updated_at);
  return Boolean(stamp) && cursorOf(docs[0].id, stamp!) === cursor;
}

async function freshPerson(id: string): Promise<CheckinResult> {
  const data = (await collection().doc(id).get()).data();
  return data && data.removed !== true
    ? { kind: "ok", person: serialise(id, data) }
    : { kind: "not_found" };
}

function historyEntry(actor: FinalsActor, entry: Data): Data {
  return {
    ...entry,
    by: actor.email,
    via: actor.via,
    actor_sid: actor.sid,
    actor_uid: actor.uid,
    at: adminServerTimestamp(),
  };
}

export async function patchCheckin(input: CheckinPatch, actor: FinalsActor): Promise<CheckinResult> {
  const ref = collection().doc(input.id);
  const outcome = await adminDb.runTransaction(async (transaction): Promise<CheckinResult | null> => {
    const data = (await transaction.get(ref)).data();
    if (!data || data.removed === true) return { kind: "not_found" };
    const historyRef = ref.collection("history").doc(randomUUID());

    if (input.action === "mark") {
      const current = storedMarks(data)[input.step];
      // A set, not a toggle: repeating it keeps the first time and person.
      if (Boolean(current) === input.value) return null;
      transaction.update(ref, {
        [`marks.${input.step}`]: input.value
          ? { at: adminServerTimestamp(), by: actor.email }
          : adminDeleteField(),
        updated_at: adminServerTimestamp(),
      });
      transaction.create(
        historyRef,
        historyEntry(actor, {
          action: "mark",
          step: input.step,
          value: input.value,
          ...(current ? { old: current } : {}),
        }),
      );
      return null;
    }

    if (input.name !== undefined && data.added !== true) {
      return { kind: "refused", error: "Only the names of people added on the day can be edited." };
    }
    const old = { tee: data.tee ?? null, name: data.name, role: parseRole(data.role) };
    const next = {
      tee: input.tee === undefined ? old.tee : input.tee,
      name: input.name ?? old.name,
      role: input.role ?? old.role,
    };
    if (old.tee === next.tee && old.name === next.name && old.role === next.role) return null;
    transaction.update(ref, { ...next, updated_at: adminServerTimestamp() });
    transaction.create(historyRef, historyEntry(actor, { action: "details", old, new: next }));
    return null;
  });
  return outcome ?? freshPerson(input.id);
}

export async function addCheckin(input: CheckinAdd, actor: FinalsActor): Promise<CheckinResult> {
  const outcome = await adminDb.runTransaction(
    async (transaction): Promise<{ id: string } | { error: string }> => {
      // Reading the whole list inside the transaction makes concurrent adds
      // conflict and retry instead of sharing a number.
      const { docs } = await transaction.get(collection());
      const repeated = docs.find((doc) => doc.data().request_id === input.requestId);
      if (repeated) {
        return repeated.data().removed === true
          ? { error: "This person was added and has since been removed." }
          : { id: repeated.id };
      }
      if (!docs.length) return { error: "The finalist list has not been loaded yet." };
      const number = Math.max(...docs.map((doc) => Number(doc.data().number))) + 1;
      const listed = docs.filter((doc) => doc.data().removed !== true).length;
      if (listed >= CHECKIN_MAX_PEOPLE || number > 99) {
        return { error: `The list is full at ${listed} people.` };
      }
      const ref = collection().doc(checkinId(number));
      transaction.create(ref, {
        number,
        name: input.name,
        role: input.role,
        tee: input.tee,
        tentative: false,
        added: true,
        marks: {},
        request_id: input.requestId,
        created_at: adminServerTimestamp(),
        updated_at: adminServerTimestamp(),
      });
      transaction.create(
        ref.collection("history").doc(randomUUID()),
        historyEntry(actor, {
          action: "add",
          new: { name: input.name, role: input.role, tee: input.tee },
        }),
      );
      return { id: ref.id };
    },
  );
  return "error" in outcome ? { kind: "refused", error: outcome.error } : freshPerson(outcome.id);
}

export async function removeCheckin(
  id: string,
  actor: FinalsActor,
): Promise<Exclude<CheckinResult, { kind: "ok" }> | { kind: "removed" }> {
  const ref = collection().doc(id);
  return adminDb.runTransaction(async (transaction) => {
    const data = (await transaction.get(ref)).data();
    if (!data || data.removed === true) return { kind: "not_found" as const };
    if (data.added !== true) {
      return { kind: "refused" as const, error: "Only people added on the day can be removed." };
    }
    if (Object.keys(storedMarks(data)).length) {
      return { kind: "refused" as const, error: "Clear this person's marks before removing them." };
    }
    transaction.update(ref, { removed: true, updated_at: adminServerTimestamp() });
    transaction.create(
      ref.collection("history").doc(randomUUID()),
      historyEntry(actor, { action: "remove", old: { name: data.name, tee: data.tee ?? null } }),
    );
    return { kind: "removed" as const };
  });
}

export type ScanResult =
  | { kind: "ok"; person: CheckinPerson; applied: CheckinStep[] }
  | { kind: "not_found" };

/**
 * Checks someone in from their ticket: every step not already marked is marked
 * in one transaction, so a scan can never leave a person arrived-but-no-goodies
 * because a phone lost signal between two writes.
 *
 * `applied` is what this scan changed, which is empty when the ticket has been
 * scanned before. That distinction is the whole point at the goodies table: the
 * caller needs to tell "checked in just now" from "came back for a second bag",
 * and the existing mark carries the time and the person who made it.
 */
export async function scanCheckin(id: string, actor: FinalsActor): Promise<ScanResult> {
  const ref = collection().doc(id);
  const outcome = await adminDb.runTransaction(async (transaction): Promise<CheckinStep[] | null> => {
    const data = (await transaction.get(ref)).data();
    if (!data || data.removed === true) return null;
    const stored = storedMarks(data);
    const applied = CHECKIN_STEPS.filter((step) => !stored[step]);
    if (!applied.length) return [];
    const marks = Object.fromEntries(
      applied.map((step) => [`marks.${step}`, { at: adminServerTimestamp(), by: actor.email }]),
    );
    transaction.update(ref, { ...marks, updated_at: adminServerTimestamp() });
    transaction.create(
      ref.collection("history").doc(randomUUID()),
      historyEntry(actor, { action: "scan", steps: applied }),
    );
    return [...applied];
  });
  if (outcome === null) return { kind: "not_found" };
  const person = await freshPerson(id);
  return person.kind === "ok"
    ? { kind: "ok", person: person.person, applied: outcome }
    : { kind: "not_found" };
}
