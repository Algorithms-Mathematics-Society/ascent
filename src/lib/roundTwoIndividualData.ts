import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { normalizeResultUsername } from "./results";
import { parseCsv } from "./resultsStandings";
import { ROUND_TWO_FINALIST_RANKS, teamStandingFor, type RoundTwoIndividualResponse, type RoundTwoIndividualResult } from "./roundTwoIndividual";

const HEADERS = ["rank", "name", "username", "team"];

export function parseRoundTwoIndividual(source: string): Map<string, RoundTwoIndividualResult> {
  const [headers, ...rows] = parseCsv(source);
  if (!headers || headers.join(",") !== HEADERS.join(",") || rows.length === 0) throw new Error("Round 2 headers are invalid.");
  const results = new Map<string, RoundTwoIndividualResult>();
  for (const [index, fields] of rows.entries()) {
    if (fields.length !== HEADERS.length) throw new Error("Invalid Round 2 row.");
    const [rankText, , usernameText, team] = fields;
    const username = normalizeResultUsername(usernameText);
    if (!username || results.has(username)) throw new Error("Invalid or duplicate Round 2 username.");
    // The published order is authoritative.
    if (!/^\d+$/.test(rankText) || Number(rankText) !== index + 1) throw new Error("Round 2 ranks are out of order.");
    if (!team.trim()) throw new Error("Invalid Round 2 team.");
    // Names, and every detail beyond rank, stay out of the response.
    results.set(username, { username: usernameText.trim(), rank: Number(rankText), finalist: Number(rankText) <= ROUND_TWO_FINALIST_RANKS, teamStanding: teamStandingFor(team.trim()) });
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
  return result ? { result } : null;
}
