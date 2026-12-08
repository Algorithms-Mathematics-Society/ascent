import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { normalizeResultUsername } from "./results";
import { parseCsv } from "./resultsStandings";
import { ROUND_TWO_OUTCOMES, teamStandingFor, type RoundTwoIndividualResponse, type RoundTwoIndividualResult, type RoundTwoOutcome } from "./roundTwoIndividual";

const HEADERS = ["rank", "name", "username", "team", "part", "result", "checks", "attempts", "climbs", "own_comments", "own_features", "feature_list", "score"];

export function parseRoundTwoIndividual(source: string): Map<string, RoundTwoIndividualResult> {
  const [headers, ...rows] = parseCsv(source);
  if (!headers || headers.join(",") !== HEADERS.join(",") || rows.length === 0) throw new Error("Round 2 headers are invalid.");
  const results = new Map<string, RoundTwoIndividualResult>();
  const int = (text: string) => {
    if (!/^\d+$/.test(text)) throw new Error("Invalid Round 2 number.");
    return Number(text);
  };
  for (const [index, fields] of rows.entries()) {
    if (fields.length !== HEADERS.length) throw new Error("Invalid Round 2 row.");
    const [rankText, , usernameText, team, partText, outcomeText, checksText, attempts, climbs, comments, ownFeatures, featureList, scoreText] = fields;
    const username = normalizeResultUsername(usernameText);
    if (!username || results.has(username)) throw new Error("Invalid or duplicate Round 2 username.");
    const rank = int(rankText);
    // The published order is authoritative.
    if (rank !== index + 1) throw new Error("Round 2 ranks are out of order.");
    if (!ROUND_TWO_OUTCOMES.includes(outcomeText as RoundTwoOutcome)) throw new Error("Invalid Round 2 result.");
    const outcome = outcomeText as RoundTwoOutcome;
    let checks: RoundTwoIndividualResult["checks"] = null;
    if (checksText !== "-") {
      const match = /^(\d+)\/(\d+)$/.exec(checksText);
      if (!match || Number(match[2]) < 1 || Number(match[1]) > Number(match[2])) throw new Error("Invalid Round 2 checks.");
      checks = { passed: Number(match[1]), total: Number(match[2]) };
    }
    if ((outcome === "accepted" || outcome === "partial") !== (checks !== null)) throw new Error("Round 2 checks do not match the result.");
    if (outcome === "accepted" && checks && checks.passed !== checks.total) throw new Error("Accepted part did not pass every check.");
    const features = featureList ? featureList.split(";").map(f => f.trim()).filter(Boolean) : [];
    if (features.length !== int(ownFeatures)) throw new Error("Round 2 feature count does not match the list.");
    if (!/^\d+(?:\.\d+)?$/.test(scoreText)) throw new Error("Invalid Round 2 score.");
    const part = int(partText);
    if (part < 1 || part > 4 || !team.trim()) throw new Error("Invalid Round 2 team or part.");
    // Names stay out of the response, as in Round 1.
    results.set(username, {
      username: usernameText.trim(), rank, team: team.trim(), part, outcome, checks,
      attempts: int(attempts), climbs: int(climbs), ownComments: int(comments), features,
      score: Number(scoreText), teamStanding: teamStandingFor(team.trim()),
    });
  }
  return results;
}

let standings: Promise<ReadonlyMap<string, RoundTwoIndividualResult>> | undefined;

export function getRoundTwoIndividual(): Promise<ReadonlyMap<string, RoundTwoIndividualResult>> {
  standings ??= readFile(join(process.cwd(), "leaderboard/standings-ams-ascent-round-2-individual.csv"), "utf8")
    .then(parseRoundTwoIndividual)
    .catch(error => { standings = undefined; throw error; });
  return standings;
}

export async function findRoundTwoIndividual(username: string): Promise<RoundTwoIndividualResponse | null> {
  const normalized = normalizeResultUsername(username);
  if (!normalized) return null;
  const entries = await getRoundTwoIndividual();
  const result = entries.get(normalized);
  return result ? { result, totalParticipants: entries.size } : null;
}
