import { describe, expect, it } from "vitest";
import {
  cleanPersonName,
  istTime,
  parseCheckinAdd,
  parseCheckinPatch,
  stepCounts,
  teeCounts,
  type CheckinPerson,
} from "../src/lib/finalistCheckin";

const person = (number: number, extra: Partial<CheckinPerson> = {}): CheckinPerson => ({
  id: String(number).padStart(2, "0"), number, name: `Person ${number}`, role: "finalist", tee: null, tentative: false, added: false, marks: {}, ...extra,
});

describe("check-in input", () => {
  it("accepts a mark and keeps only known fields", () => {
    expect(parseCheckinPatch({ action: "mark", id: "01", step: "goodies", value: true, by: "spoof" }))
      .toEqual({ ok: true, value: { action: "mark", id: "01", step: "goodies", value: true } });
  });
  it.each([
    {}, { action: "toggle", id: "01" }, { action: "mark", id: "1", step: "goodies", value: true },
    { action: "mark", id: "00", step: "goodies", value: true }, { action: "mark", id: "../x", step: "goodies", value: true },
    { action: "mark", id: "01", step: "__proto__", value: true }, { action: "mark", id: "01", step: "goodies", value: "true" },
    { action: "mark", id: "01", step: "goodies" }, { action: "details", id: "01" }, { action: "details", id: "01", tee: "xl" },
    { action: "details", id: "01", tee: "M", name: "  " },
  ])("rejects %j", (body) => {
    expect(parseCheckinPatch(body).ok).toBe(false);
  });
  it("takes tee and name separately", () => {
    expect(parseCheckinPatch({ action: "details", id: "01", tee: null })).toEqual({ ok: true, value: { action: "details", id: "01", tee: null } });
    expect(parseCheckinPatch({ action: "details", id: "01", name: "Asha" })).toEqual({ ok: true, value: { action: "details", id: "01", name: "Asha" } });
  });
  it("cleans names and bounds them", () => {
    expect(cleanPersonName("  Asha \n  Example ")).toBe("Asha Example");
    expect(cleanPersonName("x".repeat(81))).toBeNull();
    expect(cleanPersonName("bad\u0000name")).toBeNull();
    expect(cleanPersonName(7)).toBeNull();
  });
  it("requires a request identifier to add a person", () => {
    const requestId = "a".repeat(32);
    const added = { name: "Asha Example", role: "attendee", tee: null, requestId };
    expect(parseCheckinAdd(added)).toEqual({ ok: true, value: added });
    expect(parseCheckinAdd({ ...added, requestId: undefined }).ok).toBe(false);
    expect(parseCheckinAdd({ ...added, tee: undefined }).ok).toBe(false);
    expect(parseCheckinAdd({ ...added, name: "" }).ok).toBe(false);
    // A person has to be one or the other: an add with no role is refused
    // rather than quietly filed as a finalist.
    expect(parseCheckinAdd({ ...added, role: undefined }).ok).toBe(false);
    expect(parseCheckinAdd({ ...added, role: "guest" }).ok).toBe(false);
  });
});

describe("check-in summaries", () => {
  const mark = { at: "2026-12-20T03:30:00.000Z", by: "team@example.test" };
  it("counts steps and tee sizes, with missing sizes last", () => {
    const people = [person(1, { tee: "XL", marks: { arrived: mark, goodies: mark } }), person(2, { marks: { arrived: mark } }), person(3, { tee: "S" })];
    expect(stepCounts(people)).toEqual({ arrived: 2, goodies: 1 });
    expect(teeCounts(people)).toEqual([{ label: "S", count: 1 }, { label: "XL", count: 1 }, { label: "not given", count: 1 }]);
  });
  it("shows times in IST", () => {
    expect(istTime(mark.at)).toBe("09:00");
    expect(istTime("2026-12-20T20:00:00Z")).toBe("01:30");
    expect(istTime(null)).toBeNull();
    expect(istTime("nonsense")).toBeNull();
  });
});
