import { describe, expect, it } from "vitest";
import { BoundedKeyedQueue } from "../src/lib/keyedQueue";

function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

describe("bounded keyed admission queue", () => {
  it("orders one key while another key can proceed independently", async () => {
    const queue = new BoundedKeyedQueue(2, 3);
    const blocked = gate();
    const events: string[] = [];
    const first = queue.run("campus", async () => { events.push("first"); await blocked.promise; events.push("first done"); return 1; });
    const second = queue.run("campus", async () => { events.push("second"); return 2; });
    expect(await queue.run("other", async () => 3)).toEqual({ busy: false, value: 3 });
    expect(events).toEqual(["first"]);
    blocked.release();
    expect(await Promise.all([first, second])).toEqual([{ busy: false, value: 1 }, { busy: false, value: 2 }]);
    expect(events).toEqual(["first", "first done", "second"]);
  });

  it("bounds pending work and keys, never runs rejected work, and frees capacity", async () => {
    const queue = new BoundedKeyedQueue(1, 2);
    const blocked = gate();
    let rejectedRuns = 0;
    const first = queue.run("campus", async () => { await blocked.promise; });
    const second = queue.run("campus", async () => undefined);
    expect(await queue.run("campus", async () => { rejectedRuns++; })).toEqual({ busy: true });
    expect(await queue.run("other", async () => { rejectedRuns++; })).toEqual({ busy: true });
    blocked.release();
    await Promise.all([first, second]);
    expect(await queue.run("other", async () => 1)).toEqual({ busy: false, value: 1 });
    expect(rejectedRuns).toBe(0);
  });

  it("propagates failures, unblocks successors, and cleans up failed keys", async () => {
    const queue = new BoundedKeyedQueue(1, 2);
    const failure = queue.run("campus", async () => { throw new Error("database unavailable"); });
    const next = queue.run("campus", async () => 1);
    await expect(failure).rejects.toThrow("database unavailable");
    expect(await next).toEqual({ busy: false, value: 1 });
    await expect(queue.run("campus", () => { throw new Error("synchronous failure"); })).rejects.toThrow("synchronous failure");
    expect(await queue.run("other", async () => 2)).toEqual({ busy: false, value: 2 });
  });
});
