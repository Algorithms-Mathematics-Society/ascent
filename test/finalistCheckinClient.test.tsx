import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import FinalistCheckin, { CheckinSheet } from "../src/components/admin/FinalistCheckin";
import type { CheckinPerson, CheckinStep } from "../src/lib/finalistCheckin";
import { CheckinStore, markKey, POLL_MS } from "../src/lib/finalistCheckinClient";

const loadedAt = "2026-12-20T03:30:00.000Z";
const saved = { at: loadedAt, by: "team@example.test" };
const person = (number: number, marks: CheckinPerson["marks"] = {}, extra: Partial<CheckinPerson> = {}): CheckinPerson => ({
  id: String(number).padStart(2, "0"), number, name: `Person ${number}`, tee: "M", tentative: false, added: false, marks, ...extra,
});

type Call = { method: string; url: string; headers: Record<string, string>; body: Record<string, unknown>; reply: (status: number, body?: unknown) => void; fail: () => void };
let calls: Call[];
let store: CheckinStore;
const sent = (method: string) => calls.filter((call) => call.method === method);
const flush = () => vi.advanceTimersByTimeAsync(0);
const roster = (...people: CheckinPerson[]) => ({ success: true, people, viewer: { email: "team@example.test", via: "finals" }, loadedAt: "2026-12-20T04:30:00.000Z" });
const cell = (id: string, step: CheckinStep) => {
  const view = store.getView();
  return { checked: Boolean(view.people.find((entry) => entry.id === id)?.marks[step]), state: view.states[markKey(id, step)] ?? "saved" };
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(loadedAt) });
  calls = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => new Promise((resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    calls.push({
      method: init.method!, url, headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : {},
      reply: (status, body = { success: false, error: `Error ${status}` }) => resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status })),
      fail: () => reject(new TypeError("Failed to fetch")),
    });
  })));
  store = new CheckinStore({ people: [person(1), person(2)], loadedAt });
  store.start();
});
afterEach(() => { store.stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("ticking", () => {
  it("shows the tick as saving, sends a set, and only then counts it as saved", async () => {
    store.setMark("01", "lunch", true);
    expect(cell("01", "lunch")).toEqual({ checked: true, state: "saving" });
    expect(store.getView().confirmed[0].marks.lunch).toBeUndefined();
    expect(calls[0]).toMatchObject({ method: "PATCH", url: "/api/admin-finals", headers: { "X-Ascent-Finals": "1", "Content-Type": "application/json" }, body: { action: "mark", id: "01", step: "lunch", value: true } });
    calls[0].reply(200, { success: true, person: person(1, { lunch: saved }) });
    await flush();
    expect(cell("01", "lunch")).toEqual({ checked: true, state: "saved" });
    expect(store.getView()).toMatchObject({ unsaved: 0, problems: [] });
  });

  it("sends rapid ticks one at a time, in order, with no token requests", async () => {
    store.setMark("01", "arrived", true);
    store.setMark("01", "breakfast", true);
    store.setMark("02", "arrived", true);
    expect(calls).toHaveLength(1);
    calls[0].reply(200, { success: true, person: person(1, { arrived: saved }) });
    await flush();
    expect(calls).toHaveLength(2);
    calls[1].reply(200, { success: true, person: person(1, { arrived: saved, breakfast: saved }) });
    await flush();
    calls[2].reply(200, { success: true, person: person(2, { arrived: saved }) });
    await flush();
    expect(calls.map((call) => call.method)).toEqual(["PATCH", "PATCH", "PATCH"]);
    expect(store.getView().unsaved).toBe(0);
  });

  it("delivers a correction made while the first save is still on its way", async () => {
    store.setMark("01", "lunch", true);
    store.setMark("01", "lunch", false);
    calls[0].reply(200, { success: true, person: person(1, { lunch: saved }) });
    await flush();
    expect(cell("01", "lunch")).toEqual({ checked: false, state: "saving" });
    expect(calls[1].body).toMatchObject({ value: false });
    calls[1].reply(200, { success: true, person: person(1) });
    await flush();
    expect(cell("01", "lunch")).toEqual({ checked: false, state: "saved" });
  });

  it("still sends a correction after a save whose answer was lost", async () => {
    store.setMark("01", "lunch", true);
    calls[0].fail();
    await flush();
    store.setMark("01", "lunch", false);
    expect(store.getView().unsaved).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent("PATCH")[1].body).toMatchObject({ value: false });
  });
});

describe("failures", () => {
  it.each(["network", "timeout", "500", "wifi sign-in page"])("keeps a tick visibly unsaved after %s and retries it", async (failure) => {
    store.hide();
    store.setMark("01", "lunch", true);
    if (failure === "network") calls[0].fail();
    if (failure === "500") calls[0].reply(500);
    if (failure === "wifi sign-in page") calls[0].reply(200, "<html>Welcome to the wifi</html>");
    if (failure === "timeout") await vi.advanceTimersByTimeAsync(10_000);
    await flush();
    expect(cell("01", "lunch")).toEqual({ checked: true, state: "unsaved" });
    expect(store.getView().confirmed[0].marks.lunch).toBeUndefined();
    expect(store.getView().problems).toMatchObject([{ label: "Lunch for Person 1", canDiscard: false }]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toHaveLength(2);
    calls[1].reply(200, { success: true, person: person(1, { lunch: saved }) });
    await flush();
    expect(store.getView()).toMatchObject({ unsaved: 0, problems: [] });
  });

  it("retries at once on request, and lets other changes pass a failing one", async () => {
    store.hide();
    store.setMark("01", "lunch", true);
    store.setMark("02", "lunch", true);
    calls[0].reply(500);
    await flush();
    store.retryNow();
    expect(calls[1].body).toMatchObject({ id: "02" });
  });

  it.each([403, 404, 409, 422])("does not loop on a %i, and offers retry or discard", async (status) => {
    store.hide();
    store.setMark("01", "lunch", true);
    calls[0].reply(status, { success: false, error: "Refused." });
    await flush();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(1);
    expect(store.getView().problems).toEqual([{ key: markKey("01", "lunch"), label: "Lunch for Person 1", error: "Refused.", canDiscard: true }]);
    store.retryNow();
    expect(calls).toHaveLength(2);
    calls[1].reply(status, { success: false, error: "Refused." });
    await flush();
    store.discard(markKey("01", "lunch"));
    expect(cell("01", "lunch")).toEqual({ checked: false, state: "saved" });
  });

  it("repeats a lost add with the same identifier", async () => {
    store.add("New Person", "L");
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
    calls[0].reply(200, roster(person(1, { dinner: saved }), person(2)));
    await flush();
    expect(cell("01", "dinner").checked).toBe(true);
    expect(store.getView()).toMatchObject({ connection: "live", updatedAt: "2026-12-20T04:30:00.000Z" });
  });

  it("never clobbers a pending or failed tick", async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
    store.setMark("01", "lunch", true);
    sent("GET")[0].reply(200, roster(person(1), person(2)));
    await flush();
    expect(cell("01", "lunch")).toEqual({ checked: true, state: "saving" });
    sent("PATCH")[0].reply(403);
    await flush();
    await vi.advanceTimersByTimeAsync(POLL_MS);
    sent("GET")[1].reply(200, roster(person(1), person(2)));
    await flush();
    expect(cell("01", "lunch")).toEqual({ checked: true, state: "unsaved" });
  });

  it("drops an answer that started before a save finished", async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
    store.setMark("01", "lunch", true);
    sent("PATCH")[0].reply(200, { success: true, person: person(1, { lunch: saved }) });
    await flush();
    sent("GET")[0].reply(200, roster(person(1), person(2)));
    await flush();
    expect(cell("01", "lunch")).toEqual({ checked: true, state: "saved" });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent("GET")).toHaveLength(2);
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
    store.setMark("01", "lunch", true);
    store.setMark("02", "dinner", true);
    calls[0].reply(401);
    await flush();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(1);
    expect(store.getView()).toMatchObject({ expired: true, unsaved: 2 });
    expect(store.getView().problems.map((problem) => problem.label)).toEqual(["Lunch for Person 1", "Dinner for Person 2"]);
    store.resume();
    expect(store.getView().expired).toBe(false);
    expect(sent("PATCH")[1].body).toMatchObject({ id: "01", step: "lunch", value: true });
    sent("PATCH")[1].reply(200, { success: true, person: person(1, { lunch: saved }) });
    await flush();
    sent("PATCH")[2].reply(200, { success: true, person: person(2, { dinner: saved }) });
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

describe("markup", () => {
  const viewer = { email: "team@example.test", via: "finals" as const };
  it("labels real checkboxes and says who marked them and when", () => {
    const html = renderToStaticMarkup(<CheckinSheet roster={{ people: [person(1, { breakfast: saved }, { tentative: true, tee: null })], viewer, loadedAt }} />);
    expect(html).toContain('role="checkbox" aria-checked="true" aria-label="Breakfast, Person 1"');
    expect(html).toContain('role="checkbox" aria-checked="false" aria-label="Lunch, Person 1"');
    expect(html).toContain("Marked by team@example.test at 09:00 IST");
    expect(html).toContain("tentative");
    expect(html).toContain("not given 1");
    expect(html).toContain("Live · updated 09:00");
  });
  it("explains an empty roster", () => {
    const html = renderToStaticMarkup(<CheckinSheet roster={{ people: [], viewer, loadedAt }} />);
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
