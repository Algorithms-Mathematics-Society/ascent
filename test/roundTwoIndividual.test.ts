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
    expect(first).toMatchObject({ rank: 1, team: "Lynx", part: 3, outcome: "accepted", teamStanding: { rank: 1, qualified: true } });
    expect(results.get("deeptam-bhar")!.teamStanding).toEqual({ rank: 6, qualified: false });
    expect(results.get("vanshika-garg")!.teamStanding).toBeNull();
    // Duplicate names resolve to the semifinalist's own Round 1 username.
    expect(results.get("tanmay-gupta")!.team).toBe("Draco");
    expect(results.get("aditya-kumar-2")!.team).toBe("Knights");
    for (const result of results.values()) {
      expect(isRoundTwoIndividualResponse({ result, totalParticipants: results.size })).toBe(true);
    }
  });

  it("rejects a response whose team rank does not match the published standings", async () => {
    const { parseRoundTwoIndividual } = await import("@/lib/roundTwoIndividualData");
    const result = { ...parseRoundTwoIndividual(csv).get("saurabh-kumar")!, teamStanding: { rank: 2, qualified: true } };
    expect(isRoundTwoIndividualResponse({ result, totalParticipants: 84 })).toBe(false);
  });

  it("keeps names and internal notes out of the published data", () => {
    expect(csv.split("\n")[0]).not.toMatch(/summary|circumstance/);
  });
});
