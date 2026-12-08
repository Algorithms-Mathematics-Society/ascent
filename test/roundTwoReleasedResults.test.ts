import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/results/round-2/route";

describe("released Round 2 individual results", () => {
  it("retires the conflicting public lookup without exposing a result or caching it", async () => {
    const response = await POST();
    expect(response.status).toBe(410);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const data = await response.json();
    expect(data.url).toBe("/certificate");
    expect(data.result).toBeUndefined();
    expect(data.error).toContain("registered email");
  });
});
