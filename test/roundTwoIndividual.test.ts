import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { isRoundTwoIndividualResponse } from "@/lib/roundTwoIndividual";

vi.mock("server-only", () => ({}));
const csv = readFileSync("leaderboard/standings-ams-ascent-round-2-individual.csv", "utf8");

describe("Round 2 individual results", () => {
  it("parses every published row with team ranks for the six ranked teams", async () => {
    const { parseRoundTwoIndividual } = await import("@/lib/roundTwoIndividualData");
    const results = parseRoundTwoIndividual(csv);
    expect(results.size).toBe(84);
    const first = results.get("saurabh-kumar")!;
    expect(first).toEqual({ username: "saurabh-kumar", rank: 1, finalist: true, teamStanding: { team: "Lynx", rank: 1, qualified: true } });
    expect(results.get("deeptam-bhar")!.teamStanding).toEqual({ team: "Cancer", rank: 6, qualified: false });
    expect(results.get("vanshika-garg")!.teamStanding).toBeNull();
    // Duplicate names resolve to the semifinalist's own Round 1 username.
    expect(results.get("tanmay-gupta")!.teamStanding?.team).toBe("Draco");
    expect(results.get("aditya-kumar-2")!.rank).toBe(43);
    for (const result of results.values()) {
      expect(result.finalist).toBe(result.rank <= 30);
      expect(isRoundTwoIndividualResponse({ result })).toBe(true);
    }
  });

  it("rejects a response whose team rank does not match the published standings", async () => {
    const { parseRoundTwoIndividual } = await import("@/lib/roundTwoIndividualData");
    const result = { ...parseRoundTwoIndividual(csv).get("saurabh-kumar")!, teamStanding: { team: "Lynx", rank: 2, qualified: true } };
    expect(isRoundTwoIndividualResponse({ result })).toBe(false);
    expect(isRoundTwoIndividualResponse({ result: { ...result, teamStanding: null, finalist: false } })).toBe(false);
  });

  it("publishes ranks only", () => {
    expect(csv.split("\n")[0]).toBe("rank,name,username,team");
  });
});
