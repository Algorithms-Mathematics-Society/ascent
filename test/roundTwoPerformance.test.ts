import { describe, expect, it } from "vitest";
import {
  pairwiseGaps,
  qualifierRows,
  summarize,
  timeAxis,
} from "@/lib/roundTwoPerformance";
import { ROUND_TWO_RESULTS } from "@/content/roundTwoResults";

// Same fixture as the AMS website's ascentPerformance.test.mjs: published
// figures with anonymous names, deliberately out of rank order.
const standings = [
  { rank: 2, team: "B", milliseconds: 173.9, spread: 1.85, qualified: true },
  { rank: 1, team: "A", milliseconds: 164.05, spread: 1.86, qualified: true },
  { rank: 3, team: "C", milliseconds: 179.64, spread: 0.93, qualified: true },
  { rank: 4, team: "D", milliseconds: 184.55, spread: 2.75, qualified: true },
  { rank: 5, team: "E", milliseconds: 186.79, spread: 1.34, qualified: true },
  { rank: 6, team: "F", milliseconds: 199.19, spread: 3.51, qualified: false },
];

describe("Round 2 performance figures", () => {
  it("only qualifiers, in rank order", () => {
    const rows = qualifierRows(standings);
    expect(rows.map((r) => r.team)).toEqual(["A", "B", "C", "D", "E"]);
  });

  it("gaps, percentages and ratios are measured from the fastest team", () => {
    const rows = qualifierRows(standings);
    expect(rows.map((r) => r.gapMs)).toEqual([0, 9.85, 15.59, 20.5, 22.74]);
    expect(rows.map((r) => r.gapPercent)).toEqual([0, 6, 9.5, 12.5, 13.9]);
    expect(rows[0].ratio).toBe(1);
    expect(rows[4].ratio).toBe(1.139);
  });

  it("margin to the next team, null for the last qualifier", () => {
    const rows = qualifierRows(standings);
    expect(rows.map((r) => r.marginToNext)).toEqual([
      9.85,
      5.74,
      4.91,
      2.24,
      null,
    ]);
  });

  it("spread as a percent of the team's own time", () => {
    const rows = qualifierRows(standings);
    expect(rows[2].spreadPercent).toBe(0.52);
  });

  it("summary picks the fastest, the field width, the closest finish and the steadiest", () => {
    const summary = summarize(qualifierRows(standings));
    expect(summary.fastest.team).toBe("A");
    expect(summary.fieldWidthMs).toBe(22.74);
    expect(summary.closest.ahead.team).toBe("D");
    expect(summary.closest.behind.team).toBe("E");
    expect(summary.closest.marginMs).toBe(2.24);
    expect(summary.steadiest.team).toBe("C");
  });

  it("summary refuses fewer than two teams", () => {
    expect(() => summarize(qualifierRows(standings.slice(0, 1)))).toThrow();
  });

  it("pairwise gaps are antisymmetric with a zero diagonal", () => {
    const gaps = pairwiseGaps(qualifierRows(standings));
    gaps.forEach((row, i) => {
      expect(row[i]).toBe(0);
      // `|| 0` folds -0 into 0, as the source test's strict equality did.
      row.forEach((value, j) => expect(value).toBe(-gaps[j][i] || 0));
    });
    expect(gaps[4][0]).toBe(22.74);
  });

  it("time axis snaps to the step and covers every time", () => {
    const axis = timeAxis(qualifierRows(standings));
    expect(axis.min).toBe(160);
    expect(axis.max).toBe(190);
    expect(axis.ticks).toEqual([160, 165, 170, 175, 180, 185, 190]);
  });

  it("the published standings produce the same figures as the fixture", () => {
    const published = qualifierRows(ROUND_TWO_RESULTS.teams);
    const fixture = qualifierRows(standings);
    expect(published.map(({ team: _team, ...rest }) => rest)).toEqual(
      fixture.map(({ team: _team, ...rest }) => rest),
    );
    expect(published.map((r) => r.team)).toEqual([
      "Lynx",
      "Virgo",
      "Draco",
      "Perseus",
      "Octans",
    ]);
  });

  it("the page description agrees with the standings it summarises", () => {
    const [winner] = ROUND_TWO_RESULTS.teams;
    expect(ROUND_TWO_RESULTS.metaDescription).toContain(
      `${winner.team} finished first at ${winner.milliseconds.toFixed(2)} ms`,
    );
    expect(ROUND_TWO_RESULTS.teams.filter((team) => team.qualified)).toHaveLength(5);
    expect(ROUND_TWO_RESULTS.metaDescription).toContain("finals selection are available through the certificate portal");
  });
});
