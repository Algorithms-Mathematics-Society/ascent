// Copy for the Ascent Round 2 Performance tab. Every figure on the tab is
// derived at build time from ROUND_TWO_RESULTS (content/roundTwoResults.ts) by
// lib/roundTwoPerformance.ts; nothing here restates a number by hand.

export const ROUND_TWO_PATHS = {
  roundOne: "/results",
  standings: "/results/round-2",
  performance: "/results/round-2/performance",
} as const;

export type RoundTwoTabHref =
  typeof ROUND_TWO_PATHS.standings | typeof ROUND_TWO_PATHS.performance;

export const ROUND_TWO_TABS = {
  label: "Round 2 results views",
  items: [
    { label: "Standings", href: ROUND_TWO_PATHS.standings },
    { label: "Performance", href: ROUND_TWO_PATHS.performance },
  ],
} as const;

/** The round switch shared by the Round 1 and Round 2 results pages. */
export const RESULTS_ROUNDS = {
  label: "Choose results round",
  items: [
    { label: "Round 2", href: ROUND_TWO_PATHS.standings },
    { label: "Round 1", href: ROUND_TWO_PATHS.roundOne },
  ],
} as const;

export const ROUND_TWO_PERFORMANCE = {
  metaTitle: "Round 2 performance | Ascent 2026",
  metaDescription:
    "How the five fastest Ascent 2026 Round 2 teams compare: time, gap to the fastest team, margin between ranks, and consistency across 100 timed repetitions.",
  eyebrow: "Ascent 2026 · Round 2",
  title: "How the fastest teams compare",
  lede: "This page compares the five fastest teams in the published team timing standings. Every figure is calculated from the published median time and spread on the Standings tab, which were measured over 100 timed repetitions of each team's best accepted revision on identical hardware.",
  summaryLabel: "Headline figures",
  tiles: {
    fastest: "Fastest time",
    fieldWidth: "First to fifth",
    closest: "Closest finish",
    steadiest: "Steadiest team",
    fieldWidthNote: "between the first and fifth teams",
    closestNote: "ahead of",
    steadiestNote: "spread",
  },
  chartsLabel: "Charts",
  times: {
    title: "Time",
    caption: "Each team's median time on a shared scale. Lower is faster.",
    axisNote: (min: number) =>
      `The axis starts at ${min} ms so the gaps are visible.`,
  },
  gap: {
    title: "Gap to the fastest team",
    caption: "Milliseconds behind Lynx. Bars start at zero.",
  },
  margin: {
    title: "Margin over the next team",
    caption:
      "How far each team finished ahead of the team ranked directly below it among these five teams.",
  },
  spread: {
    title: "Consistency",
    caption:
      "The spread is the interquartile range of the 100 repetitions: the width of the middle half of the timings. A smaller spread means steadier performance from run to run.",
  },
  tablesLabel: "Tables",
  pairwise: {
    title: "Head to head",
    caption:
      "Each cell is the row team's time minus the column team's time. A negative value means the row team was faster.",
    corner: "Row minus column (ms)",
    sameTeam: "same team",
  },
  table: {
    title: "All figures",
    caption: "Every number on this page, for reference.",
    columns: {
      rank: "Rank",
      team: "Team",
      time: "Time (ms)",
      gap: "Gap (ms)",
      gapPercent: "Gap (%)",
      ratio: "× fastest",
      spread: "Spread (ms)",
      spreadPercent: "Spread (% of time)",
    },
  },
  note: "Spreads describe run-to-run variation within each team's 100 repetitions. Where two teams' times are closer than their spreads, the ranking reflects the measured times, which is how Round 2 was scored.",
  back: { label: "See the full standings", href: ROUND_TWO_PATHS.standings },
} as const;
