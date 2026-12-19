/** Finalist check-in: types, labels, parsing and summaries. Safe on the client. */

export const CHECKIN_STEPS = ["arrived", "breakfast", "lunch", "dinner", "goodies"] as const;
export type CheckinStep = (typeof CHECKIN_STEPS)[number];

export const CHECKIN_STEP_LABEL: Record<CheckinStep, string> = {
  arrived: "Arrived",
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  goodies: "Goodies",
};

export const TEE_SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;
export type TeeSize = (typeof TEE_SIZES)[number];

export const CHECKIN_MAX_PEOPLE = 60;
export const CHECKIN_NAME_MAX = 80;

/** Required on every finals mutation. A cross-site form cannot send it. */
export const FINALS_REQUEST_HEADER = "X-Ascent-Finals";

/** `by` is the signed-in email. The finals login is shared, so it may stand for several people. */
export type CheckinMark = { at: string | null; by: string };

export type CheckinPerson = {
  id: string;
  number: number;
  name: string;
  tee: TeeSize | null;
  tentative: boolean;
  added: boolean;
  marks: Partial<Record<CheckinStep, CheckinMark>>;
};

export type FinalsViewer = { email: string; via: "finals" | "admin" };

export type CheckinRoster = {
  people: CheckinPerson[];
  viewer: FinalsViewer;
  loadedAt: string;
  /** Opaque. Sent back with the next poll so a quiet one costs a single read. */
  cursor: string | null;
};

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
type Body = Record<string, unknown>;

const bad = (error: string) => ({ ok: false as const, error });

export function checkinId(number: number): string {
  return String(number).padStart(2, "0");
}

export function isCheckinId(value: unknown): value is string {
  return typeof value === "string" && /^\d{2}$/.test(value) && value !== "00";
}

export function isCheckinStep(value: unknown): value is CheckinStep {
  return (CHECKIN_STEPS as readonly unknown[]).includes(value);
}

/** undefined means invalid; null means not given. */
export function parseTee(value: unknown): TeeSize | null | undefined {
  if (value === null) return null;
  return (TEE_SIZES as readonly unknown[]).includes(value) ? (value as TeeSize) : undefined;
}

/** Trimmed, single spaced name, or null when it is empty, too long or has control characters. */
export function cleanPersonName(value: unknown): string | null {
  if (typeof value !== "string" || value.length > CHECKIN_NAME_MAX * 4) return null;
  const name = value.normalize("NFC").replace(/\s+/g, " ").trim();
  return name && name.length <= CHECKIN_NAME_MAX && !/[\p{Cc}\p{Cf}]/u.test(name) ? name : null;
}

const NAME_ERROR = `Enter a name of up to ${CHECKIN_NAME_MAX} characters.`;
const TEE_ERROR = "Choose a tee size from the list.";

export type CheckinPatch =
  | { action: "mark"; id: string; step: CheckinStep; value: boolean }
  | { action: "details"; id: string; tee?: TeeSize | null; name?: string };

export function parseCheckinPatch(body: Body): Parsed<CheckinPatch> {
  if (!isCheckinId(body.id)) return bad("Choose a person from the list.");
  if (body.action === "mark") {
    if (!isCheckinStep(body.step)) return bad("Unknown check-in step.");
    if (typeof body.value !== "boolean") return bad("A mark must be on or off.");
    return { ok: true, value: { action: "mark", id: body.id, step: body.step, value: body.value } };
  }
  if (body.action === "details") {
    // Each field is optional, so saving one never sends a stale copy of the other.
    const value: CheckinPatch = { action: "details", id: body.id };
    if (body.tee !== undefined) {
      const tee = parseTee(body.tee);
      if (tee === undefined) return bad(TEE_ERROR);
      value.tee = tee;
    }
    if (body.name !== undefined) {
      const name = cleanPersonName(body.name);
      if (!name) return bad(NAME_ERROR);
      value.name = name;
    }
    return "tee" in value || "name" in value ? { ok: true, value } : bad("Nothing to change.");
  }
  return bad("Unknown check-in action.");
}

export type CheckinAdd = { name: string; tee: TeeSize | null; requestId: string };

export function parseCheckinAdd(body: Body): Parsed<CheckinAdd> {
  const name = cleanPersonName(body.name);
  if (!name) return bad(NAME_ERROR);
  const tee = parseTee(body.tee);
  if (tee === undefined) return bad(TEE_ERROR);
  if (typeof body.requestId !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(body.requestId)) {
    return bad("This request is missing its identifier. Reload the page and try again.");
  }
  return { ok: true, value: { name, tee, requestId: body.requestId } };
}

export function stepCounts(people: readonly CheckinPerson[]): Record<CheckinStep, number> {
  return Object.fromEntries(
    CHECKIN_STEPS.map((step) => [step, people.filter((person) => person.marks[step]).length]),
  ) as Record<CheckinStep, number>;
}

/** Sizes in order, then "not given". Zero counts are left out, as on the paper sheet. */
export function teeCounts(people: readonly CheckinPerson[]): { label: string; count: number }[] {
  return [...TEE_SIZES, null]
    .map((tee) => ({
      label: tee ?? "not given",
      count: people.filter((person) => person.tee === tee).length,
    }))
    .filter((entry) => entry.count > 0);
}

/** "13:05" in IST. Computed by hand so server and browser markup always agree. */
export function istTime(iso: string | null): string | null {
  const time = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(time)
    ? new Date(time + 330 * 60_000).toISOString().slice(11, 16)
    : null;
}
