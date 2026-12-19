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
  id: String(number).padStart(2, "0"), number, name: `Person ${number}`, tee: null, tentative: false, added: false, marks: {}, ...extra,
});

describe("check-in input", () => {
  it("accepts a mark and keeps only known fields", () => {
    expect(parseCheckinPatch({ action: "mark", id: "01", step: "lunch", value: true, by: "spoof" }))
      .toEqual({ ok: true, value: { action: "mark", id: "01", step: "lunch", value: true } });
  });
  it.each([
    {}, { action: "toggle", id: "01" }, { action: "mark", id: "1", step: "lunch", value: true },
    { action: "mark", id: "00", step: "lunch", value: true }, { action: "mark", id: "../x", step: "lunch", value: true },
    { action: "mark", id: "01", step: "__proto__", value: true }, { action: "mark", id: "01", step: "lunch", value: "true" },
    { action: "mark", id: "01", step: "lunch" }, { action: "details", id: "01" }, { action: "details", id: "01", tee: "xl" },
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
    expect(parseCheckinAdd({ name: "Asha Example", tee: null, requestId })).toEqual({ ok: true, value: { name: "Asha Example", tee: null, requestId } });
    expect(parseCheckinAdd({ name: "Asha Example", tee: null }).ok).toBe(false);
    expect(parseCheckinAdd({ name: "Asha Example", requestId }).ok).toBe(false);
    expect(parseCheckinAdd({ name: "", tee: null, requestId }).ok).toBe(false);
  });
});

describe("check-in summaries", () => {
  const mark = { at: "2026-12-20T03:30:00.000Z", by: "team@example.test" };
  it("counts steps and tee sizes, with missing sizes last", () => {
    const people = [person(1, { tee: "XL", marks: { arrived: mark, lunch: mark } }), person(2, { marks: { arrived: mark } }), person(3, { tee: "S" })];
    expect(stepCounts(people)).toEqual({ arrived: 2, breakfast: 0, lunch: 1, dinner: 0, goodies: 0 });
    expect(teeCounts(people)).toEqual([{ label: "S", count: 1 }, { label: "XL", count: 1 }, { label: "not given", count: 1 }]);
  });
  it("shows times in IST", () => {
    expect(istTime(mark.at)).toBe("09:00");
    expect(istTime("2026-12-20T20:00:00Z")).toBe("01:30");
    expect(istTime(null)).toBeNull();
    expect(istTime("nonsense")).toBeNull();
  });
});
