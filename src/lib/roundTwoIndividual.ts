import { ROUND_TWO_RESULTS } from "@/content/roundTwoResults";

export type RoundTwoOutcome = "accepted" | "partial" | "tried" | "none";

export type RoundTwoIndividualResult = {
  username: string;
  rank: number;
  team: string;
  part: number;
  outcome: RoundTwoOutcome;
  /** Checks passed and total, or null when the part never ran. */
  checks: { passed: number; total: number } | null;
  attempts: number;
  climbs: number;
  ownComments: number;
  features: string[];
  score: number;
  /** Set only for members of the six ranked teams. */
  teamStanding: { rank: number; qualified: boolean } | null;
};

export type RoundTwoIndividualResponse = { result: RoundTwoIndividualResult; totalParticipants: number };

export const ROUND_TWO_OUTCOMES: readonly RoundTwoOutcome[] = ["accepted", "partial", "tried", "none"];

/** The six ranked teams from the published team standings, by team name. */
export function teamStandingFor(team: string): RoundTwoIndividualResult["teamStanding"] {
  const ranked = ROUND_TWO_RESULTS.teams.find(entry => entry.team.toLowerCase() === team.toLowerCase());
  return ranked ? { rank: ranked.rank, qualified: ranked.qualified } : null;
}

/** Fail closed before rendering a malformed lookup response. */
export function isRoundTwoIndividualResponse(value: unknown): value is RoundTwoIndividualResponse {
  const record = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
  const integer = (v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): v is number =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
  if (!record(value) || !record(value.result) || !integer(value.totalParticipants, 1)) return false;
  const r = value.result;
  if (typeof r.username !== "string" || !integer(r.rank, 1, value.totalParticipants) || typeof r.team !== "string" || !r.team ||
    !integer(r.part, 1, 4) || !ROUND_TWO_OUTCOMES.includes(r.outcome as RoundTwoOutcome) || !integer(r.attempts, 0) ||
    !integer(r.climbs, 0) || !integer(r.ownComments, 0) || typeof r.score !== "number" || !Number.isFinite(r.score) ||
    !Array.isArray(r.features) || !r.features.every(f => typeof f === "string")) return false;
  if (r.checks !== null && (!record(r.checks) || !integer(r.checks.total, 1) || !integer(r.checks.passed, 0, r.checks.total))) return false;
  const expected = teamStandingFor(r.team);
  if (expected === null ? r.teamStanding !== null
    : !record(r.teamStanding) || r.teamStanding.rank !== expected.rank || r.teamStanding.qualified !== expected.qualified) return false;
  return true;
}
