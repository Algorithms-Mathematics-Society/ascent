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
    setting: "Lecture Hall 3 · IIT Bombay",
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
  roundThree: "2026-12-20T10:00:00+05:30",
  roundThreeEnds: "2026-12-20T21:00:00+05:30",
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
    timing: "20 December 2026 · 10:00 am IST · Next",
    body: "Finals take place at Lecture Hall 3, IIT Bombay, Powai, from 10:00 am to 9:00 pm IST. Invited finalists should confirm attendance by email to team@amshq.in by 11 December.",
  },
];

export const FAQ: FaqItem[] = [
  {
    q: "When and where are the finals?",
    a: "Sunday 20 December 2026, from 10:00 am to 9:00 pm IST at Lecture Hall 3, IIT Bombay, Powai. Allow time for entry at the campus gate and the walk to the hall.",
  },
  {
    q: "How do I confirm my attendance?",
    a: "Invited finalists should email team@amshq.in by Friday 11 December 2026 with their full name and ‘Attending’ or ‘Not attending’. Please email the team directly; the notification sender does not receive replies.",
  },
  {
    q: "What if I am on the reserve list?",
    a: "Email team@amshq.in by 11 December with your full name and ‘Available’ or ‘Not available’. If a place opens, the team will email you directly. Wait for a confirmed place before booking travel; reimbursement applies only to confirmed finalists.",
  },
  {
    q: "Are travel and accommodation covered?",
    a: "Confirmed finalists book and pay for their own travel. Round-trip travel to Mumbai is reimbursed up to ₹6,000 against tickets and receipts. Accommodation is not provided. Book your return after 9:00 pm and allow time to reach your station or airport.",
  },
  {
    q: "What should I bring?",
    a: "Bring your own laptop and charger, with a C++ compiler and editor installed and tested, a government photo ID and your physical college ID. An extension cord, pen and notebook are useful. Keep your travel tickets and receipts.",
  },
  {
    q: "Are meals provided?",
    a: "Breakfast, lunch and evening snacks are provided. Dinner is not included, so plan your own for the evening.",
  },
  {
    q: "Where can I find my results and certificates?",
    a: "Round 2 standings are on the results page. Use the certificate portal with your registered email and emailed code to see the certificates available to your account. Contact team@amshq.in from your registered email if a file or detail needs checking.",
  },
  {
    q: "Can I still register?",
    a: "Registration, Round 1 and Round 2 are complete. Finals attendance is by invitation; an entry status or certificate alone does not confirm a finals place.",
  },
  {
    q: "What determines my score?",
    a: "Correctness comes first: an incorrect solution does not score. In Round 1 your rank then comes from how quickly you submit correct answers. From Round 2 onward, valid solutions are measured against a common baseline and the performance improvement drives the ranking. Follow the official instructions for the relevant round.",
  },
];
