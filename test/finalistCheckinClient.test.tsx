import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import FinalistCheckin, { CheckinSheet } from "../src/components/admin/FinalistCheckin";
import type { CheckinPerson, CheckinStep } from "../src/lib/finalistCheckin";
import { CheckinStore, FULL_READ_MS, IDLE_POLL_MS, markKey, POLL_MS, storedUnsavedCount } from "../src/lib/finalistCheckinClient";

const loadedAt = "2026-12-20T03:30:00.000Z";
const saved = { at: loadedAt, by: "team@example.test" };
const person = (number: number, marks: CheckinPerson["marks"] = {}, extra: Partial<CheckinPerson> = {}): CheckinPerson => ({
  id: String(number).padStart(2, "0"), number, name: `Person ${number}`, role: "finalist", tee: "M", tentative: false, added: false, marks, ...extra,
});

type Call = { method: string; url: string; headers: Record<string, string>; body: Record<string, unknown>; reply: (status: number, body?: unknown) => void; fail: () => void };
let calls: Call[];
let store: CheckinStore;
let storage: Map<string, string>;
const viewer = { email: "team@example.test", via: "finals" as const };
const CURSOR = "02:1766203200.123456000";
const open = (via: "finals" | "admin" = "finals") => new CheckinStore({ people: [person(1), person(2)], loadedAt, cursor: CURSOR, viewer: { ...viewer, via } });
const sent = (method: string) => calls.filter((call) => call.method === method);
const flush = () => vi.advanceTimersByTimeAsync(0);
const roster = (...people: CheckinPerson[]) => ({ success: true, people, viewer, cursor: "01:1766203300.5", loadedAt: "2026-12-20T04:30:00.000Z" });
const unchanged = { success: true, unchanged: true, viewer, loadedAt: "2026-12-20T04:31:00.000Z" };
const cell = (id: string, step: CheckinStep) => {
  const view = store.getView();
  return { checked: Boolean(view.people.find((entry) => entry.id === id)?.marks[step]), state: view.states[markKey(id, step)] ?? "saved" };
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(loadedAt) });
  calls = [];
  storage = new Map();
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => new Promise((resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    calls.push({
      method: init.method!, url, headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : {},
      reply: (status, body = { success: false, error: `Error ${status}` }) => resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status })),
      fail: () => reject(new TypeError("Failed to fetch")),
    });
  })));
  store = open();
  store.start();
});
afterEach(() => { store.stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("ticking", () => {
  it("shows the tick as saving, sends a set, and only then counts it as saved", async () => {
    store.setMark("01", "goodies", true);
    expect(cell("01", "goodies")).toEqual({ checked: true, state: "saving" });
    expect(store.getView().confirmed[0].marks.goodies).toBeUndefined();
    expect(calls[0]).toMatchObject({ method: "PATCH", url: "/api/admin-finals", headers: { "X-Ascent-Finals": "1", "Content-Type": "application/json" }, body: { action: "mark", id: "01", step: "goodies", value: true } });
    calls[0].reply(200, { success: true, person: person(1, { goodies: saved }) });
    await flush();
    expect(cell("01", "goodies")).toEqual({ checked: true, state: "saved" });
    expect(store.getView()).toMatchObject({ unsaved: 0, problems: [] });
  });

  it("sends rapid ticks one at a time, in order, with no token requests", async () => {
    store.setMark("01", "arrived", true);
    store.setMark("01", "arrived", true);
    store.setMark("02", "arrived", true);
    expect(calls).toHaveLength(1);
    calls[0].reply(200, { success: true, person: person(1, { arrived: saved }) });
    await flush();
    expect(calls).toHaveLength(2);
    calls[1].reply(200, { success: true, person: person(1, { arrived: saved, goodies: saved }) });
    await flush();
    calls[2].reply(200, { success: true, person: person(2, { arrived: saved }) });
    await flush();
    // Then one look at the list, now that nothing is waiting.
    expect(calls.map((call) => call.method)).toEqual(["PATCH", "PATCH", "PATCH", "GET"]);
    expect(store.getView().unsaved).toBe(0);
  });

  it("delivers a correction made while the first save is still on its way", async () => {
    store.setMark("01", "goodies", true);
    store.setMark("01", "goodies", false);
    calls[0].reply(200, { success: true, person: person(1, { goodies: saved }) });
    await flush();
    expect(cell("01", "goodies")).toEqual({ checked: false, state: "saving" });
    expect(calls[1].body).toMatchObject({ value: false });
    calls[1].reply(200, { success: true, person: person(1) });
    await flush();
    expect(cell("01", "goodies")).toEqual({ checked: false, state: "saved" });
  });

  it("still sends a correction after a save whose answer was lost", async () => {
    store.setMark("01", "goodies", true);
    calls[0].fail();
    await flush();
    store.setMark("01", "goodies", false);
    expect(store.getView().unsaved).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent("PATCH")[1].body).toMatchObject({ value: false });
  });
});

describe("failures", () => {
  it.each(["network", "timeout", "500", "wifi sign-in page"])("keeps a tick visibly unsaved after %s and retries it", async (failure) => {
    store.hide();
    store.setMark("01", "goodies", true);
    if (failure === "network") calls[0].fail();
    if (failure === "500") calls[0].reply(500);
    if (failure === "wifi sign-in page") calls[0].reply(200, "<html>Welcome to the wifi</html>");
    if (failure === "timeout") await vi.advanceTimersByTimeAsync(10_000);
    await flush();
    expect(cell("01", "goodies")).toEqual({ checked: true, state: "unsaved" });
    expect(store.getView().confirmed[0].marks.goodies).toBeUndefined();
    expect(store.getView().problems).toMatchObject([{ label: "Goodies for Person 1", canDiscard: false }]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toHaveLength(2);
    calls[1].reply(200, { success: true, person: person(1, { goodies: saved }) });
    await flush();
    expect(store.getView()).toMatchObject({ unsaved: 0, problems: [] });
  });

  it("retries at once on request, and lets other changes pass a failing one", async () => {
    store.hide();
    store.setMark("01", "goodies", true);
    store.setMark("02", "goodies", true);
    calls[0].reply(500);
    await flush();
    store.retryNow();
    expect(calls[1].body).toMatchObject({ id: "02" });
  });

  it.each([403, 404, 409, 422])("does not loop on a %i, and offers retry or discard", async (status) => {
    store.hide();
    store.setMark("01", "goodies", true);
    calls[0].reply(status, { success: false, error: "Refused." });
    await flush();
    sent("GET")[0].reply(200, roster(person(1), person(2)));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent("PATCH")).toHaveLength(1);
    expect(store.getView().problems).toEqual([{ key: markKey("01", "goodies"), label: "Goodies for Person 1", error: "Refused.", canDiscard: true }]);
    store.retryNow();
    expect(sent("PATCH")).toHaveLength(2);
    sent("PATCH")[1].reply(status, { success: false, error: "Refused." });
    await flush();
    store.discard(markKey("01", "goodies"));
    expect(cell("01", "goodies")).toEqual({ checked: false, state: "saved" });
  });

  it("repeats a lost add with the same identifier", async () => {
    store.add("New Person", "attendee", "L");
    calls[0].fail();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent("POST")).toHaveLength(2);
    expect(sent("POST")[1].body).toEqual(sent("POST")[0].body);
    expect(sent("POST")[0].body.requestId).toMatch(/^[0-9a-f]{32}$/);
    sent("POST")[1].reply(200, { success: true, person: person(3, {}, { added: true }) });
    await flush();
    expect(store.getView().people.map((entry) => entry.id)).toEqual(["01", "02", "03"]);
  });

  it("treats a repeated removal as done", async () => {
    store.remove("02");
    calls[0].reply(404);
    await flush();
    expect(store.getView().people.map((entry) => entry.id)).toEqual(["01"]);
    expect(store.getView().unsaved).toBe(0);
  });
});

describe("polling", () => {
  it("brings in other organizers' marks every few seconds without overlapping", async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(sent("GET")).toHaveLength(1);
    void store.poll();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent("GET")).toHaveLength(1);
    calls[0].reply(200, roster(person(1, { goodies: saved }), person(2)));
    await flush();
    expect(cell("01", "goodies").checked).toBe(true);
    expect(store.getView()).toMatchObject({ connection: "live", updatedAt: "2026-12-20T04:30:00.000Z" });
  });

  it("never clobbers a pending or failed tick", async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
    store.setMark("01", "goodies", true);
    sent("GET")[0].reply(200, roster(person(1), person(2)));
    await flush();
    expect(cell("01", "goodies")).toEqual({ checked: true, state: "saving" });
    sent("PATCH")[0].reply(403);
    await flush();
    sent("GET")[1].reply(200, roster(person(1), person(2)));
    await flush();
    expect(cell("01", "goodies")).toEqual({ checked: true, state: "unsaved" });
  });

  it("drops an answer that started before a save finished", async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
    store.setMark("01", "goodies", true);
    sent("PATCH")[0].reply(200, { success: true, person: person(1, { goodies: saved }) });
    await flush();
    sent("GET")[0].reply(200, roster(person(1), person(2)));
    await flush();
    expect(cell("01", "goodies")).toEqual({ checked: true, state: "saved" });
    expect(sent("GET")).toHaveLength(2);
    // Its own save changed the list, so the next poll asks for all of it.
    expect(sent("GET")[1].url).toBe("/api/admin-finals");
  });

  it("sends the cursor, and treats an unchanged answer as a good poll", async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(calls[0].url).toBe(`/api/admin-finals?cursor=${encodeURIComponent(CURSOR)}`);
    store.offline();
    calls[0].reply(200, unchanged);
    await flush();
    expect(store.getView()).toMatchObject({ connection: "live", updatedAt: unchanged.loadedAt });
    expect(store.getView().people).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(calls[1].url).toBe(calls[0].url);
    calls[1].reply(200, roster(person(1, { goodies: saved }), person(2)));
    await flush();
    expect(cell("01", "goodies").checked).toBe(true);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(calls[2].url).toContain(encodeURIComponent("01:1766203300.5"));
  });

  it("asks for the whole list again after five minutes of unchanged answers", async () => {
    const answered = new Set<Call>();
    const run = async (ms: number) => {
      for (let passed = 0; passed < ms; passed += 1_000) {
        await vi.advanceTimersByTimeAsync(1_000);
        for (const call of sent("GET")) if (!answered.has(call)) {
          answered.add(call);
          call.reply(200, call.url.includes("cursor=") ? unchanged : roster(person(1, { goodies: saved }), person(2)));
        }
        await flush();
      }
    };
    await run(FULL_READ_MS - 1_000);
    expect(cell("01", "goodies").checked).toBe(false);
    await run(IDLE_POLL_MS + 1_000);
    expect(cell("01", "goodies").checked).toBe(true);
    expect(sent("GET").filter((call) => !call.url.includes("cursor="))).toHaveLength(1);
  });

  it("does not adopt the cursor of an answer it dropped", async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
    store.setMark("01", "goodies", true);
    sent("PATCH")[0].reply(403);
    await flush();
    sent("GET")[0].reply(200, unchanged);
    await flush();
    expect(store.getView().updatedAt).toBe(loadedAt);
    expect(sent("GET")[1].url).toBe("/api/admin-finals");
  });

  it("slows down after two quiet minutes and speeds up on a change", async () => {
    const answer = async (body: unknown) => { sent("GET").at(-1)!.reply(200, body); await flush(); };
    for (let index = 0; index < 24; index++) { await vi.advanceTimersByTimeAsync(POLL_MS); await answer(unchanged); }
    const quiet = sent("GET").length;
    await vi.advanceTimersByTimeAsync(IDLE_POLL_MS - 1);
    expect(sent("GET")).toHaveLength(quiet);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent("GET")).toHaveLength(quiet + 1);
    await answer(roster(person(1, { goodies: saved }), person(2)));
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(sent("GET")).toHaveLength(quiet + 2);
  });

  it("pauses while hidden, resumes at once, and says when it is not connected", async () => {
    store.hide();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(0);
    store.wake();
    expect(store.getView().connection).toBe("checking");
    expect(sent("GET")).toHaveLength(1);
    calls[0].fail();
    await flush();
    expect(store.getView().connection).toBe("offline");
    await vi.advanceTimersByTimeAsync(POLL_MS);
    calls[1].reply(200, roster(person(1), person(2)));
    await flush();
    expect(store.getView().connection).toBe("live");
  });
});

describe("ended session", () => {
  it("stops, lists what was not saved, and sends it after signing in", async () => {
    store.setMark("01", "goodies", true);
    store.setMark("02", "goodies", true);
    calls[0].reply(401);
    await flush();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(1);
    expect(store.getView()).toMatchObject({ expired: true, unsaved: 2 });
    expect(store.getView().problems.map((problem) => problem.label)).toEqual(["Goodies for Person 1", "Goodies for Person 2"]);
    store.resume();
    expect(store.getView().expired).toBe(false);
    expect(sent("PATCH")[1].body).toMatchObject({ id: "01", step: "goodies", value: true });
    sent("PATCH")[1].reply(200, { success: true, person: person(1, { goodies: saved }) });
    await flush();
    sent("PATCH")[2].reply(200, { success: true, person: person(2, { goodies: saved }) });
    await flush();
    expect(store.getView()).toMatchObject({ expired: false, unsaved: 0 });
  });

  it("notices a sign-in made in another tab", async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
    calls[0].reply(401);
    await flush();
    expect(store.getView().expired).toBe(true);
    store.wake();
    calls[1].reply(200, roster(person(1), person(2)));
    await flush();
    expect(store.getView().expired).toBe(false);
  });
});

describe("changes that are not saved yet", () => {
  it("survive a reload of the tab and are sent again", async () => {
    store.setMark("01", "goodies", true);
    store.add("New Person", "attendee", "L");
    calls[0].fail();
    await flush();
    const { requestId } = JSON.parse([...storage.values()][0])[0].change;
    store.stop();
    calls = [];
    expect(storedUnsavedCount()).toBe(2);

    store = open();
    expect(store.getView().unsaved).toBe(0); // hydration must match the server
    store.start(); store.stop(); store.start(); // strict mode
    expect(store.getView().unsaved).toBe(2);
    expect(store.getView().problems).toHaveLength(2);
    expect(cell("01", "goodies")).toEqual({ checked: true, state: "unsaved" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", body: { requestId, name: "New Person" } });
    calls[0].reply(200, { success: true, person: person(3, {}, { added: true }) });
    await flush();
    expect(calls[1].body).toMatchObject({ id: "01", step: "goodies", value: true });
    calls[1].reply(200, { success: true, person: person(1, { goodies: saved }) });
    await flush();
    expect(store.getView().unsaved).toBe(0);
    expect(storage.size).toBe(0);
  });

  it("are dropped after six hours, and broken storage is harmless", () => {
    store.setMark("01", "goodies", true);
    vi.setSystemTime(Date.now() + 6 * 3600_000);
    expect(storedUnsavedCount()).toBe(0);
    storage.set([...storage.keys()][0], "{nonsense");
    expect(storedUnsavedCount()).toBe(0);
    vi.stubGlobal("sessionStorage", undefined);
    store.setMark("02", "goodies", true);
    expect(store.getView().unsaved).toBe(2);
  });

  it("all show as unsaved while offline, including ones not tried yet", async () => {
    store.hide();
    store.setMark("01", "arrived", true);
    store.setMark("01", "goodies", true);
    calls[0].fail();
    await flush();
    store.setMark("02", "goodies", true);
    expect(store.getView().unsaved).toBe(3);
    expect(store.getView().problems.map((problem) => problem.error)).toEqual(Array(3).fill("No connection."));
    for (const [id, step] of [["01", "arrived"], ["01", "goodies"], ["02", "goodies"]] as const) expect(cell(id, step).state).toBe("unsaved");
  });

  it("show a pending add and a pending removal at once", async () => {
    store.add("New Person", "attendee", null);
    store.remove("02");
    expect(store.getView().adding).toMatchObject([{ name: "New Person", refused: false }]);
    expect([...store.getView().removing]).toEqual(["02"]);
    calls[0].reply(409, { success: false, error: "The list is full." });
    await flush();
    expect(store.getView().adding).toMatchObject([{ name: "New Person", refused: true }]);
    calls[1].reply(200, { success: true, id: "02" });
    await flush();
    expect(store.getView().removing.size).toBe(0);
    expect(store.getView().people.map((entry) => entry.id)).toEqual(["01"]);
  });

  it("send only the detail that was edited", () => {
    store.setDetails("01", { name: "New Name" });
    expect(calls[0].body).toEqual({ action: "details", id: "01", name: "New Name" });
    store.setDetails("02", { tee: null });
    expect(store.getView().people[1]).toMatchObject({ tee: null, name: "Person 2" });
  });
});

describe("late and passing refusals", () => {
  it("ignores a 401 from before the latest sign-in", async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
    store.setMark("01", "goodies", true);
    sent("PATCH")[0].reply(401);
    await flush();
    store.resume();
    await flush();
    sent("GET")[0].reply(401); // asked before signing in
    await flush();
    expect(store.getView().expired).toBe(false);
    expect(sent("PATCH")).toHaveLength(2);
    expect(sent("GET")).toHaveLength(2);
  });

  it("sends a change again when its 401 predates the sign-in", async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
    store.setMark("01", "goodies", true);
    sent("GET")[0].reply(401);
    await flush();
    store.resume();
    sent("PATCH")[0].reply(401);
    await flush();
    expect(store.getView().expired).toBe(false);
    expect(sent("PATCH")).toHaveLength(2);
  });

  it("asks once more before signing an administrator out", async () => {
    store.stop();
    store = open("admin");
    store.start();
    await vi.advanceTimersByTimeAsync(POLL_MS);
    calls[0].reply(401);
    await flush();
    expect(store.getView().expired).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    calls[1].reply(401);
    await flush();
    expect(store.getView().expired).toBe(true);
  });
});

describe("markup", () => {
  const cursor = null;
  it("labels real checkboxes and says who marked them and when", () => {
    const html = renderToStaticMarkup(<CheckinSheet initialTab="list" roster={{ people: [person(1, { arrived: saved }, { tentative: true, tee: null })], viewer, loadedAt, cursor }} />);
    expect(html).toContain('role="checkbox" aria-checked="true" aria-label="Arrived, Person 1"');
    expect(html).toContain('role="checkbox" aria-checked="false" aria-label="Goodies, Person 1"');
    expect(html).toContain("Marked by team@example.test at 09:00 IST");
    expect(html).toContain("tentative");
    expect(html).toContain("not given 1");
    expect(html).toContain("Live · updated 09:00");
  });
  it("explains an empty roster", () => {
    const html = renderToStaticMarkup(<CheckinSheet initialTab="list" roster={{ people: [], viewer, loadedAt, cursor }} />);
    expect(html).toContain("has not been loaded yet");
    expect(html).not.toContain("Add a person");
  });
  it("shows a login form that phones can save, and no names, when signed out", () => {
    const html = renderToStaticMarkup(<FinalistCheckin initial={null} />);
    expect(html).toMatch(/type="email"[^>]*autoComplete="username"/i);
    expect(html).toMatch(/type="password"[^>]*autoComplete="current-password"/i);
    expect(html).not.toContain('role="checkbox"');
  });
});
