// Derived performance figures for the Ascent Round 2 qualifiers, computed at
// build time from the published standings in content/roundTwoResults.ts. No
// new measurements: every number here is arithmetic on the published time and
// spread, so the Performance tab can never disagree with the Standings tab.

export interface StandingInput {
  rank: number;
  team: string;
  milliseconds: number;
  spread: number;
  qualified: boolean;
}

export interface PerformanceRow {
  rank: number;
  team: string;
  /** The published time, in milliseconds. */
  milliseconds: number;
  /** The published spread (interquartile range), in milliseconds. */
  spread: number;
  /** Milliseconds behind the fastest team; 0 for the fastest. */
  gapMs: number;
  /** Percent slower than the fastest team; 0 for the fastest. */
  gapPercent: number;
  /** Time as a multiple of the fastest time; 1 for the fastest. */
  ratio: number;
  /** Spread as a percent of the team's own time. */
  spreadPercent: number;
  /** Milliseconds ahead of the next-ranked team, or null for the last row. */
  marginToNext: number | null;
}

export interface PerformanceSummary {
  fastest: PerformanceRow;
  /** Time between first and last of the rows. */
  fieldWidthMs: number;
  /** The smallest margin between consecutive ranks. */
  closest: { ahead: PerformanceRow; behind: PerformanceRow; marginMs: number };
  /** The row with the smallest spread. */
  steadiest: PerformanceRow;
}

const round = (value: number, places: number) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

/** The qualifying teams, in rank order, with every derived figure. */
export function qualifierRows(
  standings: readonly StandingInput[],
): PerformanceRow[] {
  const rows = standings
    .filter((team) => team.qualified)
    .sort((a, b) => a.rank - b.rank);
  if (rows.length === 0) return [];
  const fastest = rows[0].milliseconds;
  return rows.map((team, index) => {
    const next = rows[index + 1];
    return {
      rank: team.rank,
      team: team.team,
      milliseconds: team.milliseconds,
      spread: team.spread,
      gapMs: round(team.milliseconds - fastest, 2),
      gapPercent: round(((team.milliseconds - fastest) / fastest) * 100, 1),
      ratio: round(team.milliseconds / fastest, 3),
      spreadPercent: round((team.spread / team.milliseconds) * 100, 2),
      marginToNext: next
        ? round(next.milliseconds - team.milliseconds, 2)
        : null,
    };
  });
}

/** Headline figures for the stat tiles. Requires at least two rows. */
export function summarize(rows: readonly PerformanceRow[]): PerformanceSummary {
  if (rows.length < 2) throw new Error("summarize needs at least two teams");
  let closestIndex = 0;
  rows.forEach((row, index) => {
    const margin = row.marginToNext;
    const best = rows[closestIndex].marginToNext;
    if (margin !== null && (best === null || margin < best))
      closestIndex = index;
  });
  const steadiest = rows.reduce((best, row) =>
    row.spread < best.spread ? row : best,
  );
  return {
    fastest: rows[0],
    fieldWidthMs: round(
      rows[rows.length - 1].milliseconds - rows[0].milliseconds,
      2,
    ),
    closest: {
      ahead: rows[closestIndex],
      behind: rows[closestIndex + 1],
      marginMs: rows[closestIndex].marginToNext ?? 0,
    },
    steadiest,
  };
}

/** Pairwise differences: cell [i][j] is row i's time minus row j's time, in ms. */
export function pairwiseGaps(rows: readonly PerformanceRow[]): number[][] {
  return rows.map((a) =>
    rows.map((b) => round(a.milliseconds - b.milliseconds, 2)),
  );
}

/** Clean axis bounds and ticks around the times, on a fixed step. */
export function timeAxis(rows: readonly PerformanceRow[], step = 5) {
  const times = rows.map((row) => row.milliseconds);
  const min = Math.floor(Math.min(...times) / step) * step;
  const max = Math.ceil(Math.max(...times) / step) * step;
  const ticks: number[] = [];
  for (let tick = min; tick <= max; tick += step) ticks.push(tick);
  return { min, max: max === min ? min + step : max, ticks };
}
