import { ROUND_TWO_RESULTS } from "@/content/roundTwoResults";

/** Ranks only. Team details are shown only for the six ranked teams. */
export type RoundTwoIndividualResult = {
  username: string;
  rank: number;
  /** Individual ranks 1 to ROUND_TWO_FINALIST_RANKS go through to the finals. */
  finalist: boolean;
  teamStanding: { team: string; rank: number; qualified: boolean } | null;
};

export const ROUND_TWO_FINALIST_RANKS = 30;

/** No participant count: the field size is not published. */
export type RoundTwoIndividualResponse = { result: RoundTwoIndividualResult };

/** The six ranked teams from the published team standings, by team name. */
export function teamStandingFor(team: string): RoundTwoIndividualResult["teamStanding"] {
  const ranked = ROUND_TWO_RESULTS.teams.find(entry => entry.team.toLowerCase() === team.toLowerCase());
  return ranked ? { team: ranked.team, rank: ranked.rank, qualified: ranked.qualified } : null;
}

/** Fail closed before rendering a malformed lookup response. */
export function isRoundTwoIndividualResponse(value: unknown): value is RoundTwoIndividualResponse {
  const record = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
  const integer = (v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): v is number =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
  if (!record(value) || !record(value.result)) return false;
  const r = value.result;
  if (typeof r.username !== "string" || !integer(r.rank, 1) || r.finalist !== (r.rank <= ROUND_TWO_FINALIST_RANKS)) return false;
  if (r.teamStanding === null) return true;
  if (!record(r.teamStanding) || typeof r.teamStanding.team !== "string") return false;
  const expected = teamStandingFor(r.teamStanding.team);
  return expected !== null && r.teamStanding.rank === expected.rank && r.teamStanding.qualified === expected.qualified;
}
