export type HeroStat = { label: string; value: string };
export type ScoringStep = {
  label: string;
  title: string;
  body: string;
};
export type CompetitionRound = {
  number: string;
  phase: string;
  participation: string;
  setting: string;
  focus: string;
};
export type TimelinePhase = {
  phase: string;
  timing: string;
  body: string;
};
export type FaqItem = { q: string; a: string };

export const HERO_STATS: HeroStat[] = [
  { label: "Scoring", value: "Measured speedup" },
  { label: "Language", value: "C++20" },
  { label: "Entry", value: "Free" },
];

export const SCORING_STEPS: ScoringStep[] = [
  {
    label: "01 / Correct",
    title: "Preserve the result",
    body: "Every optimization must remain correct. A faster wrong answer does not score.",
  },
  {
    label: "02 / Measure",
    title: "Run against the baseline",
    body: "Valid submissions are evaluated in a controlled environment against the same starting point.",
  },
  {
    label: "03 / Rank",
    title: "Rank by speedup",
    body: "Your measured speedup determines your place in the rankings.",
  },
];

export const COMPETITION_ROUNDS: CompetitionRound[] = [
  {
    number: "01",
    phase: "C++ qualifier",
    participation: "Individual",
    setting: "AMS Access",
    focus: "C++ proficiency, puzzles and live debugging. Correct answers and how quickly you submit them decide who advances.",
  },
  {
    number: "02",
    phase: "Online team round",
    participation: "Team",
    setting: "Online · AMS Access",
    focus: "AMS assigns selected participants to algorithm-matched teams. Collaborate, use in-app voice chat, and implement solutions together.",
  },
  {
    number: "03",
    phase: "Codebase finale",
    participation: "Finalists",
    setting: "Mumbai · Tentative",
    focus: "Optimize a real codebase while preserving its required behaviour.",
  },
];

// Master fact sheet, compiled 11 September 2026: selected calendar Version A.
// Earlier stages are complete; finals are confirmed for 20 December 2026.
/**
 * ISO forms of the dates rendered in TIMELINE below, for structured data.
 * Change these in the same edit as the display strings.
 */
export const SCHEDULE_ISO = {
  registrationOpens: "2026-09-24T06:00:00+05:30",
  registrationCloses: "2026-10-20T23:59:59+05:30",
  roundOne: "2026-10-24T14:00:00+05:30",
  roundOneEnds: "2026-10-24T16:00:00+05:30",
  roundTwoTest: "2026-12-01T00:00:00+05:30",
  roundTwo: "2026-12-06T00:00:00+05:30",
  roundThree: "2026-12-20T00:00:00+05:30",
  roundThreeEnds: "2026-12-20T23:59:59+05:30",
} as const;

export const TIMELINE: TimelinePhase[] = [
  {
    phase: "Registration opens",
    timing: "24 September 2026 · Complete",
    body: "Registration closed on 20 October 2026.",
  },
  {
    phase: "Round 1: Proficiency",
    timing: "24 October 2026 · 2:00 pm IST · Complete",
    body: "Two hours, online on AMS Access with remote proctoring. C++ proficiency, puzzles, and live debugging.",
  },
  {
    phase: "Round 2 platform test",
    timing: "1 December 2026 · Complete",
    body: "The Round 2 platform test in the AMS Access app is complete.",
  },
  {
    phase: "Round 2: Implementation",
    timing: "6 December 2026 · Complete",
    body: "Round 2 is complete. Teams competed online in the AMS Access app. Results are available.",
  },
  {
    phase: "Finals: Mastery",
    timing: "20 December 2026 · Next",
    body: "Selected finalists advance directly to the finals on 20 December. Check your registered email for instructions.",
  },
];

export const FAQ: FaqItem[] = [
  {
    q: "Who can register?",
    a: "Registration is open to candidates in India and across the Asia-Pacific region. Seats for candidates outside India are limited to 100 for this edition. Advancement depends on the qualification process and your contest results.",
  },
  {
    q: "What determines my score?",
    a: "Correctness comes first: an incorrect solution does not score. In Round 1 your rank then comes from how quickly you submit correct answers. From Round 2 onward, valid solutions are measured against a common baseline and the performance improvement drives the ranking. The syllabus describes each round in detail.",
  },
  {
    q: "Do I need a team when I register?",
    a: "No. Registration and Round 1 are individual. For Round 2, AMS will assign selected participants to teams using a matching algorithm.",
  },
  {
    q: "Which compiler and hardware will be used?",
    a: "The competition uses C++20. The exact compiler, flags, target hardware, allowed libraries, and measurement method will be published with the official rules before the qualifier.",
  },
  {
    q: "When are registration and the competition rounds?",
    a: "Registration, Round 1 and Round 2 are complete. Selected finalists advance directly to the finals on 20 December 2026. Check your registered email for instructions.",
  },
  {
    q: "How did Round 2 work?",
    a: "Round 2 took place online in the AMS Access app on 6 December 2026, following the platform test on 1 December. AMS assigned participants to teams, with in-app voice chat for collaboration. Round 2 results are available.",
  },
  {
    q: "What happens after I submit the form?",
    a: "Check your email and mobile number carefully before you submit, because they are how the Ascent team reaches you. After you submit, the page confirms your registration and shows your entry reference, and a confirmation email is sent to the address you gave. You can view your entry at any time from the entry status page. If anything is wrong, email team@amshq.in and we will reply within 24 to 48 hours.",
  },
  {
    q: "What do I need to sit Round 1?",
    a: "Round 1 runs on AMS Access, our proctored competition application. Windows, macOS and Linux are supported, and screen recording may be required. You can download AMS Access and test your setup from 15 October 2026, ahead of the round on 24 October. Full requirements are at https://www.amsaccess.com. If your machine cannot run it, email team@amshq.in and we will help you sort it out.",
  },
  {
    q: "Is there an entry fee?",
    a: "No. Registration for Ascent is free.",
  },
];
