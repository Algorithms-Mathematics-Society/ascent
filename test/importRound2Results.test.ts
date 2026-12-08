import { describe, expect, it, vi } from "vitest";
import {
  assertProject,
  buildRound2Plan,
  parseArgs,
  parseChecks,
  parseEmails,
  parseOutcome,
  parseScore,
  round2Doc,
  round2DocDifferences,
} from "../scripts/import-round2-results";
import { emailHash } from "../scripts/import-certificates";
import { round2Standing } from "../src/lib/certificates/shared";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: {} }));

const HEADER =
  "rank,name,team,part,result,checks,attempts,climbs,own_comments,modern_score,score,summary,circumstance";

function row(rank: number, overrides: Partial<Record<string, string>> = {}) {
  const cells = {
    rank: String(rank),
    name: `Person ${rank}`,
    team: `Team ${rank % 3}`,
    part: String((rank % 4) + 1),
    result: "accepted",
    checks: "19/19",
    attempts: "3",
    climbs: "1",
    own_comments: "2",
    modern_score: "9",
    score: (1000 - rank).toFixed(2),
    summary: '"Strong work, clear reasoning, keep going"',
    circumstance: '"internal, staff only"',
    ...overrides,
  };
  return HEADER.split(",").map((key) => cells[key as keyof typeof cells]).join(",");
}
function csv(count: number, tweak: (rank: number) => Partial<Record<string, string>> = () => ({})) {
  return [HEADER, ...Array.from({ length: count }, (_, i) => row(i + 1, tweak(i + 1)))].join("\n");
}
function emails(count: number, tweak: (rank: number) => string | undefined = () => undefined) {
  return JSON.stringify(
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [String(i + 1), tweak(i + 1) ?? `Person${i + 1}@Example.test`]),
    ),
  );
}

describe("Round 2 import: field parsing", () => {
  it("requires an explicit matching project for connected operations", () => {
    expect(() => assertProject({}, "demo-ascent-r2")).toThrow(/--project/);
    expect(() => assertProject({ project: "production" }, "demo-ascent-r2")).toThrow(/--project/);
    expect(() => assertProject({}, undefined)).toThrow(/--project/);
    expect(() => assertProject({ project: "demo-ascent-r2" }, "demo-ascent-r2")).not.toThrow();
  });
  it("maps results to outcomes and rejects unknown ones", () => {
    expect(parseOutcome("accepted")).toBe("accepted");
    expect(parseOutcome("partial")).toBe("partial");
    expect(parseOutcome("no submission")).toBe("no_submission");
    expect(parseOutcome("tried")).toBe("tried");
    expect(() => parseOutcome("passed")).toThrow(/unknown result/);
  });
  it("parses checks and scores", () => {
    expect(parseChecks("19/19")).toEqual({ passed: 19, total: 19 });
    expect(parseChecks("2/21")).toEqual({ passed: 2, total: 21 });
    expect(parseChecks("-")).toEqual({ passed: null, total: null });
    for (const bad of ["20/19", "0/0", "x/19", "19", "19/19/19"])
      expect(() => parseChecks(bad)).toThrow();
    expect(parseScore("1046.43")).toBe(1046.43);
    expect(parseScore("-10.0")).toBe(-10);
    for (const bad of ["", "NaN", "Infinity", "1e3", "12,5"])
      expect(() => parseScore(bad)).toThrow();
  });
  it("assigns standings by rank", () => {
    expect([1, 30, 31, 40, 41, 97].map(round2Standing)).toEqual([
      "finalist", "finalist", "reserve", "reserve", "participant", "participant",
    ]);
  });
  it("normalizes emails and rejects bad files", () => {
    expect(parseEmails('{"1":" A@B.test "}').get(1)).toBe("a@b.test");
    expect(() => parseEmails("[]")).toThrow();
    expect(() => parseEmails('{"x":"a@b.test"}')).toThrow(/not a rank/);
    expect(() => parseEmails('{"1":"nope"}')).toThrow(/no valid email/);
    expect(() => parseEmails("{")).toThrow(/not valid JSON/);
  });
  it("parses arguments", () => {
    expect(parseArgs(["--commit", "--project", "demo"]).commit).toBe(true);
    expect(parseArgs([]).commit).toBe(false);
    expect(() => parseArgs(["--project"])).toThrow();
    expect(() => parseArgs(["--force"])).toThrow(/Unknown argument/);
  });
});

describe("Round 2 import: plan validation", () => {
  it("builds a plan and documents without the coaching or staff columns", () => {
    const plan = buildRound2Plan({
      csvSource: csv(45, (rank) => (rank === 44 ? { result: "no submission", checks: "-" } : {})),
      emailsSource: emails(45),
    });
    expect(plan).toHaveLength(45);
    expect(plan[0]).toMatchObject({ rank: 1, standing: "finalist", email: "person1@example.test", hash: emailHash("person1@example.test") });
    expect(plan[35].standing).toBe("reserve");
    expect(plan[43]).toMatchObject({ outcome: "no_submission", checksPassed: null, checksTotal: null, standing: "participant" });
    const doc = round2Doc(plan[0], plan.length);
    expect(Object.keys(doc).sort()).toEqual([
      "checks_passed", "checks_total", "edition", "name", "outcome", "part", "rank", "round", "score", "standing", "team", "total",
    ]);
    expect(doc).toMatchObject({ edition: "ascent-2026", round: 2, total: 45, score: 999 });
    expect(JSON.stringify(plan.map((entry) => round2Doc(entry, 45)))).not.toMatch(/Strong work|staff only/);
  });
  it("produces documents the server parser accepts", async () => {
    const { parseRound2Result } = await import("../src/lib/certificates/round2");
    const plan = buildRound2Plan({ csvSource: csv(42), emailsSource: emails(42) });
    for (const entry of plan) expect(parseRound2Result({ ...round2Doc(entry, 42) })).not.toBeNull();
  });
  it("aborts on gaps, missing or duplicate emails, unknown results and bad numbers, never printing an email", () => {
    const cases: [string, string, RegExp][] = [
      [csv(3, (rank) => (rank === 2 ? { rank: "3" } : {})), emails(3), /contiguous/],
      [csv(3), emails(2), /rank 3: no email/],
      [csv(3), emails(4), /rank 4 has no CSV row/],
      [csv(3), emails(3, (rank) => (rank === 3 ? "person1@example.test" : undefined)), /ranks 1 and 3 share the email p\*\*\*@example\.test/],
      [csv(3, (rank) => (rank === 2 ? { result: "passed" } : {})), emails(3), /unknown result/],
      [csv(3, (rank) => (rank === 2 ? { checks: "20/19" } : {})), emails(3), /out of range/],
      [csv(3, (rank) => (rank === 2 ? { score: "abc" } : {})), emails(3), /not a number/],
      [csv(3, (rank) => (rank === 2 ? { part: "5" } : {})), emails(3), /part/],
      [csv(3, (rank) => (rank === 2 ? { team: "" } : {})), emails(3), /team is empty/],
      [HEADER, "{}", /no rows/],
    ];
    for (const [csvSource, emailsSource, message] of cases) {
      let error: unknown;
      try { buildRound2Plan({ csvSource, emailsSource }); } catch (caught) { error = caught; }
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(message);
      expect((error as Error).message).not.toMatch(/person\d+@/i);
    }
    expect(() => buildRound2Plan({ csvSource: "rank,name\n1,A", emailsSource: emails(1) })).toThrow(/missing column/);
  });
  it("reports stored documents that drift from the plan", () => {
    const [entry] = buildRound2Plan({ csvSource: csv(1), emailsSource: emails(1) });
    const doc = round2Doc(entry, 1);
    expect(round2DocDifferences({ ...doc, imported_at: new Date() }, doc)).toEqual([]);
    expect(round2DocDifferences(undefined, doc)).toEqual(["missing"]);
    expect(round2DocDifferences({ ...doc, score: 1 }, doc)).toEqual(["score"]);
    expect(round2DocDifferences({ ...doc, summary: "x" }, doc)).toEqual(["unexpected field summary"]);
  });
});
