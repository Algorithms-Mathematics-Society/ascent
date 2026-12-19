import { describe, expect, it } from "vitest";
import { parseArgs, parseRoster } from "../scripts/import-finalist-checkin";
import { assertProject } from "../scripts/import-round2-results";
import { checkPassword, parseArgs as parseLoginArgs } from "../scripts/set-finals-login";

const row = (number: unknown, extra = {}) => ({ number, name: `Person ${number}`, tee: "M", tentative: false, ...extra });
const parse = (...rows: unknown[]) => parseRoster(JSON.stringify(rows));

describe("check-in roster import", () => {
  it("is a dry run unless told otherwise, and insists on the configured project", () => {
    expect(parseArgs([])).toMatchObject({ commit: false, verify: false });
    expect(parseArgs([]).file).toMatch(/finals-email\/finalist-checkin-roster\.json$/);
    expect(parseArgs(["--commit", "--project", "demo"])).toMatchObject({ commit: true, project: "demo" });
    expect(() => parseArgs(["--project", "--commit"])).toThrow(/needs a value/);
    expect(() => parseArgs(["--force"])).toThrow(/Unknown/);
    expect(() => assertProject(parseArgs(["--commit"]), "demo")).toThrow(/--project/);
    expect(() => assertProject(parseArgs(["--project", "other"]), "demo")).toThrow(/--project/);
  });
  it("sorts and keeps a missing tee as null", () => {
    expect(parse(row(2, { tee: null }), row(1)).map(({ number, tee }) => [number, tee])).toEqual([[1, "M"], [2, null]]);
  });
  it("rejects gaps, repeats and bad values before writing anything", () => {
    expect(() => parse()).toThrow(/non-empty/);
    expect(() => parse(row(1), row(3))).toThrow(/without gaps/);
    expect(() => parse(row(1), row(1))).toThrow(/unique/);
    expect(() => parse(row("1"))).toThrow(/positive integer/);
    expect(() => parse(row(1, { name: " " }))).toThrow(/name/);
    expect(() => parse(row(1, { tee: "XXXL" }))).toThrow(/tee/);
    expect(() => parse(row(1, { tee: undefined }))).toThrow(/tee/);
    expect(() => parse(row(1, { tentative: "no" }))).toThrow(/tentative/);
    expect(() => parse(null)).toThrow(/number/);
    expect(() => parse(...Array.from({ length: 61 }, (_, index) => row(index + 1)))).toThrow(/more than 60/);
  });
});

describe("finals login script", () => {
  it("never takes or repeats a password on the command line", () => {
    for (const args of [["--password", "invented-for-tests"], ["invented-for-tests"]]) {
      expect(() => parseLoginArgs(args)).toThrow(/only accepted at the prompt/);
      expect(() => parseLoginArgs(args)).not.toThrow(/invented-for-tests/);
    }
    expect(parseLoginArgs([])).toEqual({ email: "team@amshq.in", commit: false, close: false });
    expect(parseLoginArgs(["--email", "Desk@Example.test"]).email).toBe("desk@example.test");
    expect(() => parseLoginArgs(["--email", "nope"])).toThrow(/valid/);
  });
  it("checks length and the repeat", () => {
    expect(checkPassword("invented", "invented")).toBe("invented");
    expect(() => checkPassword("short", "short")).toThrow(/at least 6/);
    expect(() => checkPassword("      ", "      ")).toThrow(/at least 6/);
    expect(() => checkPassword("invented", "inventex")).toThrow(/do not match/);
  });
});
