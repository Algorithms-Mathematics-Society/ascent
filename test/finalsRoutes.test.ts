import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createHmac } from "node:crypto";

/** A small in-memory Firestore: enough for the gate, the limiter and the roster. */
const state = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  failLimiter: false,
  gateReads: 0,
  fullReads: 0,
  clock: 1_000,
  failReleases: 0,
  verifySessionCookie: vi.fn(),
}));
vi.mock("server-only", () => ({}));
// React only exports cache to server components.
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
const jar = vi.hoisted(() => ({ value: {} as Record<string, string> }));
vi.mock("next/headers", () => ({ cookies: () => ({ get: (name: string) => (jar.value[name] ? { value: jar.value[name] } : undefined) }) }));
vi.mock("@/lib/firebaseAdmin", () => {
  const DELETE = Symbol("delete");
  const snapshot = (path: string) => ({
    id: path.split("/").pop()!, exists: state.docs.has(path),
    data: () => (state.docs.has(path) ? structuredClone(state.docs.get(path)) : undefined),
  });
  const docRef = (path: string): Record<string, unknown> => ({
    path, id: path.split("/").pop(),
    collection: (name: string) => collectionRef(`${path}/${name}`),
    get: async () => { if (path === "admin_config/finals_gate") state.gateReads++; return snapshot(path); },
  });
  const list = (path: string) => [...state.docs.keys()].filter((key) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes("/")).map(snapshot);
  const collectionRef = (path: string) => ({
    path, doc: (id: string) => docRef(`${path}/${id}`),
    get: async () => { state.fullReads++; return { docs: list(path), readTime: { seconds: state.clock, nanoseconds: 0 } }; },
    orderBy: () => ({ limit: () => ({ get: async () => {
      const seconds = (doc: ReturnType<typeof snapshot>) => (doc.data()?.updated_at as { seconds: number } | undefined)?.seconds ?? 0;
      return { docs: list(path).filter(seconds).sort((a, b) => seconds(b) - seconds(a) || b.id.localeCompare(a.id)).slice(0, 1) };
    } }) }),
  });
  const set = (path: string, data: Record<string, unknown>) => state.docs.set(path, data);
  type Ref = { path: string; get: () => Promise<unknown> };
  let tail: Promise<unknown> = Promise.resolve();
  return {
    adminAuth: { verifySessionCookie: state.verifySessionCookie },
    adminServerTimestamp: () => ({ seconds: state.clock, nanoseconds: 5 }),
    adminDeleteField: () => DELETE,
    adminDb: {
      collection: collectionRef,
      // One transaction at a time, like the conflicts a real database resolves.
      runTransaction: (run: (transaction: unknown) => Promise<unknown>) => {
        const result = tail.then(() => run({
          get: (ref: Ref) => ref.get(),
          getAll: async (...refs: Ref[]) => {
            if (state.failLimiter && refs.some((ref) => ref.path.startsWith("_rate_limits"))) throw new Error("unavailable");
            return refs.map((ref) => snapshot(ref.path));
          },
          set: (ref: Ref, data: Record<string, unknown>) => {
            const before = (state.docs.get(ref.path)?.timestamps as number[] | undefined)?.length ?? 0;
            if (state.failReleases && ref.path.startsWith("_rate_limits") && (data.timestamps as number[]).length < before) { state.failReleases--; throw new Error("unavailable"); }
            set(ref.path, data);
          },
          create: (ref: Ref, data: Record<string, unknown>) => { if (state.docs.has(ref.path)) throw new Error("exists"); set(ref.path, data); },
          update: (ref: Ref, data: Record<string, unknown>) => {
            const next = structuredClone(state.docs.get(ref.path)!);
            for (const [key, value] of Object.entries(data)) {
              const [field, nested] = key.split(".");
              const target = nested ? (next[field] as Record<string, unknown>) : next;
              if (value === DELETE) delete target[nested ?? field]; else target[nested ?? field] = value;
            }
            set(ref.path, next);
          },
        }));
        tail = result.catch(() => undefined);
        return result;
      },
    },
  };
});

import { requireAdminSession } from "../src/lib/adminAuth";
import { ADMIN_CSRF_COOKIE, ADMIN_SESSION_COOKIE } from "../src/lib/adminSecurity";
import { createGate, FINALS_SESSION_COOKIE, parseGate, signSession, verifySession, type FinalsGate } from "../src/lib/finalsGate";
import { DELETE, GET, PATCH, POST } from "../src/app/api/admin-finals/route";
import { DELETE as lock, POST as signIn } from "../src/app/api/admin-finals/session/route";
import { PATCH as adminTags } from "../src/app/api/admin/registrations/[id]/operations/route";
import { POST as scan } from "../src/app/api/admin-finals/scan/route";
import { signTicket } from "../src/lib/tickets/secret";

const EMAIL = "desk@example.test";
const PASSWORD = "invented-for-tests";
const GATE = "admin_config/finals_gate";
let gate: FinalsGate;
let cookie: string;

type Options = { cookie?: string; headers?: Record<string, string | null>; body?: string };
function request(method: string, body?: unknown, options: Options = {}, path = "/api/admin-finals") {
  const headers = new Headers({ origin: "https://ascent.test", "content-type": "application/json", "x-ascent-finals": "1", cookie: options.cookie ?? `${FINALS_SESSION_COOKIE}=${cookie}` });
  for (const [name, value] of Object.entries(options.headers ?? {})) { if (value === null) headers.delete(name); else headers.set(name, value); }
  return new NextRequest(`https://ascent.test${path}`, { method, headers, ...(method === "GET" ? {} : { body: options.body ?? JSON.stringify(body) }) });
}
const login = (email: string, password: string, headers: Record<string, string> = {}) =>
  signIn(request("POST", { email, password }, { cookie: "", headers }, "/api/admin-finals/session"));
const mark = (value: boolean, options?: Options, id = "01") => PATCH(request("PATCH", { action: "mark", id, step: "goodies", value }, options));
const history = (id: string) => [...state.docs].filter(([path]) => path.startsWith(`finalist_checkins/${id}/history/`)).map(([, data]) => data);
const limiter = () => Object.fromEntries([...state.docs].filter(([path]) => path.startsWith("_rate_limits_finals_gate/")).map(([path, data]) => [path.split("/")[1] === "all" ? "all" : "ip", (data.timestamps as number[]).length]));

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  state.docs.clear(); state.failLimiter = false; state.gateReads = 0; state.fullReads = 0; state.clock = 1_000; state.failReleases = 0; jar.value = {};
  state.verifySessionCookie.mockReset().mockRejectedValue(new Error("not a Firebase session"));
  const stored = await createGate(EMAIL, PASSWORD);
  state.docs.set(GATE, stored);
  gate = parseGate(stored)!;
  cookie = signSession(gate);
  for (const number of [1, 2]) state.docs.set(`finalist_checkins/0${number}`, { number, name: `Person ${number}`, tee: null, tentative: false, added: false, marks: {} });
});

describe("roster route access", () => {
  it("needs a session for every method", async () => {
    const anonymous = { cookie: "" };
    expect((await GET(request("GET", undefined, { cookie: "", headers: { origin: null } }))).status).toBe(401);
    expect((await mark(true, anonymous)).status).toBe(401);
    expect((await POST(request("POST", {}, anonymous))).status).toBe(401);
    expect((await DELETE(request("DELETE", {}, anonymous))).status).toBe(401);
  });
  it("reads without an Origin header, sorted and never cached", async () => {
    state.docs.set("finalist_checkins/10", { number: 10, name: "Person 10", tee: "S", marks: {} });
    const response = await GET(request("GET", undefined, { headers: { origin: null } }));
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.people.map((person: { id: string }) => person.id)).toEqual(["01", "02", "10"]);
    expect(body.viewer).toEqual({ email: EMAIL, via: "finals" });
  });
  it.each<[string, Record<string, string | null>]>([
    ["no origin", { origin: null }], ["another origin", { origin: "https://evil.test" }],
    ["no finals header", { "x-ascent-finals": null }], ["a form body", { "content-type": "text/plain" }],
  ])("refuses a change with %s", async (_, headers) => {
    expect((await mark(true, { headers })).status).toBe(403);
    expect((await POST(request("POST", {}, { headers }))).status).toBe(403);
    expect((await DELETE(request("DELETE", {}, { headers }))).status).toBe(403);
    expect((await signIn(request("POST", { email: EMAIL, password: PASSWORD }, { headers }))).status).toBe(403);
    expect((await lock(request("DELETE", {}, { headers }))).status).toBe(403);
    expect(history("01")).toHaveLength(0);
  });
  it("answers 422 to unreadable, oversized and invalid bodies", async () => {
    expect((await mark(true, { body: "{" })).status).toBe(422);
    expect((await mark(true, { body: JSON.stringify({ pad: "x".repeat(5_000) }) })).status).toBe(422);
    expect((await mark(true, { body: "[]" })).status).toBe(422);
    expect((await mark(true, {}, "1")).status).toBe(422);
    expect((await POST(request("POST", { name: "Asha Example", role: "attendee", tee: null }))).status).toBe(422);
    expect((await DELETE(request("DELETE", { id: 1 }))).status).toBe(422);
  });
  it("reports an outage as 503, never as a sign-out", async () => {
    const get = vi.spyOn(state.docs, "get").mockImplementation(() => { throw new Error("down"); });
    const other = signSession({ ...gate, secret: "0".repeat(64) });
    expect((await GET(request("GET", undefined, { cookie: `${FINALS_SESSION_COOKIE}=${other}` }))).status).toBe(503);
    get.mockRestore();
  });
});

describe("polling cursor", () => {
  const poll = async (cursor?: string | null) => (await GET(request("GET", undefined, {}, `/api/admin-finals${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`))).json();
  it("answers unchanged from one document until any device writes", async () => {
    await mark(true);
    expect((await poll()).cursor).toBeNull(); // too fresh to trust
    state.clock += 10;
    const { cursor } = await poll();
    expect(cursor).toBe("01:1000.5");
    const reads = state.fullReads;
    const quiet = await poll(cursor);
    expect(quiet).toMatchObject({ success: true, unchanged: true, viewer: { email: EMAIL } });
    expect(quiet.people).toBeUndefined();
    expect(state.fullReads).toBe(reads);
    await mark(true, {}, "02");
    const changed = await poll(cursor);
    expect(changed.unchanged).toBeUndefined();
    expect(changed.people[1].marks.goodies).toBeTruthy();
  });
  it.each(["", "nonsense", "01:1000", "01:1000.5x", "99:1.1"])("reads everything for the cursor %j", async (cursor) => {
    await mark(true);
    expect((await poll(cursor)).people).toHaveLength(2);
  });
});

describe("marks and people", () => {
  it("sets rather than toggles, and keeps the first mark", async () => {
    const first = await (await mark(true)).json();
    expect(first.person.marks.goodies.by).toBe(EMAIL);
    const stored = structuredClone(state.docs.get("finalist_checkins/01"));
    state.verifySessionCookie.mockResolvedValue({ uid: "admin-1", email: "admin@example.test", ascent_admin: true });
    expect((await mark(true, { cookie: `${ADMIN_SESSION_COOKIE}=admin` })).status).toBe(200);
    expect(state.docs.get("finalist_checkins/01")).toEqual(stored);
    expect(history("01")).toHaveLength(1);
    expect((await (await mark(false)).json()).person.marks).toEqual({});
    expect((await mark(false)).status).toBe(200);
    expect(history("01")).toHaveLength(2);
    expect(history("01")[0]).toMatchObject({ action: "mark", step: "goodies", value: true, by: EMAIL, actor_sid: verifySession(cookie, gate)!.sid });
    expect(history("01")[1]).toMatchObject({ value: false, old: { by: EMAIL } });
  });
  it("answers 404 for an unknown person", async () => {
    expect((await mark(true, {}, "44")).status).toBe(404);
    expect((await DELETE(request("DELETE", { id: "44" }))).status).toBe(404);
  });
  it("lets anyone's tee change but only added people's names", async () => {
    const details = (body: object) => PATCH(request("PATCH", { action: "details", ...body }));
    expect((await (await details({ id: "01", tee: "L" })).json()).person.tee).toBe("L");
    expect((await details({ id: "01", tee: "L", name: "Someone Else" })).status).toBe(409);
    expect(state.docs.get("finalist_checkins/01")!.name).toBe("Person 1");
  });
  it("adds once per request, and removes only unmarked people added on the day", async () => {
    const body = { name: "Asha Example", role: "attendee", tee: "S", requestId: "r".repeat(32) };
    const [first, second] = await Promise.all([POST(request("POST", body)), POST(request("POST", body))]);
    expect((await first.json()).person).toMatchObject({ id: "03", added: true });
    expect((await second.json()).person.id).toBe("03");
    expect((await PATCH(request("PATCH", { action: "details", id: "03", tee: "S", name: "Asha Sample" }))).status).toBe(200);
    await mark(true, {}, "03");
    expect((await DELETE(request("DELETE", { id: "03" }))).status).toBe(409);
    await mark(false, {}, "03");
    expect((await DELETE(request("DELETE", { id: "01" }))).status).toBe(409);
    expect(await (await DELETE(request("DELETE", { id: "03" }))).json()).toEqual({ success: true, id: "03" });
    expect((await mark(true, {}, "03")).status).toBe(404);
    expect(history("03").map((entry) => entry.action)).toEqual(["add", "details", "mark", "mark", "remove"]);
    // The number is not reused, so a late retry cannot mark someone else.
    expect((await (await POST(request("POST", { ...body, requestId: "s".repeat(32) }))).json()).person.id).toBe("04");
    expect((await POST(request("POST", body))).status).toBe(409);
  });
  it("caps the list at 60 and does not add to an empty one", async () => {
    for (let number = 3; number <= 60; number++) state.docs.set(`finalist_checkins/${String(number).padStart(2, "0")}`, { number, name: `Person ${number}`, marks: {} });
    const add = () => POST(request("POST", { name: "Asha Example", role: "attendee", tee: null, requestId: "q".repeat(32) }));
    expect((await add()).status).toBe(409);
    for (const path of [...state.docs.keys()]) if (path.startsWith("finalist_checkins/")) state.docs.delete(path);
    expect((await add()).status).toBe(409);
  });
});

describe("login", () => {
  it("opens the sheet with a strict, HttpOnly, 18 hour cookie", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = await login(` ${EMAIL.toUpperCase()} `, `${PASSWORD} `);
    expect(response.status).toBe(200);
    const header = response.headers.get("set-cookie")!;
    expect(header).toMatch(/HttpOnly/i); expect(header).toMatch(/Secure/i);
    expect(header).toMatch(/SameSite=strict/i); expect(header).toMatch(/Path=\//i); expect(header).toContain("Max-Age=64800");
    expect((await GET(request("GET", undefined, { cookie: header.split(";")[0] }))).status).toBe(200);
  });
  it("gives a wrong email and a wrong password the same answer", async () => {
    const answers = await Promise.all([login("other@example.test", PASSWORD), login(EMAIL, "wrong-password"), login("other@example.test", "wrong-password")]);
    const bodies = await Promise.all(answers.map((answer) => answer.json()));
    expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401]);
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
    expect(answers.every((answer) => answer.headers.get("set-cookie") === null)).toBe(true);
  });
  it("never counts good logins", async () => {
    for (let index = 0; index < 15; index++) expect((await login(EMAIL, PASSWORD)).status).toBe(200);
    expect(limiter()).toEqual({ ip: 0, all: 0 });
  });
  it("gives the slot back on a second try when the first release fails", async () => {
    state.failReleases = 1;
    expect((await login(EMAIL, PASSWORD)).status).toBe(200);
    expect(limiter()).toEqual({ ip: 0, all: 0 });
    state.failReleases = 2;
    expect((await login(EMAIL, PASSWORD)).status).toBe(200);
  });
  it("stops after ten failures, even for the right password, and leaves sessions alone", async () => {
    for (let index = 0; index < 10; index++) expect((await login(EMAIL, "wrong-password")).status).toBe(401);
    expect((await login(EMAIL, PASSWORD)).status).toBe(429);
    expect((await login(EMAIL, "wrong-password")).status).toBe(429);
    expect(limiter()).toEqual({ ip: 10, all: 10 });
    expect((await login(EMAIL, PASSWORD, { "x-forwarded-for": "198.51.100.7" })).status).toBe(200);
    expect((await mark(true)).status).toBe(200);
  });
  it("holds the limit against a parallel burst of guesses", async () => {
    const statuses = (await Promise.all(Array.from({ length: 25 }, () => login(EMAIL, "wrong-password")))).map((response) => response.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(15);
  });
  it("cannot be dodged on Vercel with made up forwarding headers", async () => {
    vi.stubEnv("VERCEL", "1");
    const attempt = (index: number) => login(EMAIL, "wrong-password", { "x-real-ip": "203.0.113.9", "x-forwarded-for": `198.51.100.${index}`, forwarded: `for=198.51.100.${index}` });
    for (let index = 0; index < 10; index++) expect((await attempt(index)).status).toBe(401);
    expect((await attempt(99)).status).toBe(429);
  });
  it("puts requests without an edge address in one bucket on Vercel", async () => {
    vi.stubEnv("VERCEL", "1");
    for (let index = 0; index < 10; index++) await login(EMAIL, "wrong-password", { "x-forwarded-for": `198.51.100.${index}` });
    expect((await login(EMAIL, PASSWORD, { "x-forwarded-for": "198.51.100.99" })).status).toBe(429);
  });
  it("has a ceiling across all addresses", async () => {
    state.docs.set("_rate_limits_finals_gate/all", { timestamps: Array.from({ length: 100 }, () => Date.now()) });
    expect((await login(EMAIL, PASSWORD)).status).toBe(429);
    expect((await mark(true)).status).toBe(200);
  });
  it("fails closed when the limiter is down, but only for new logins", async () => {
    state.failLimiter = true;
    expect((await login(EMAIL, PASSWORD)).status).toBe(503);
    expect((await GET(request("GET"))).status).toBe(200);
  });
  it.each([["missing", undefined], ["malformed", { v: 1, email: EMAIL, salt: "", hash: "", secret: "" }]])("stays closed with a %s gate", async (_, data) => {
    if (data) state.docs.set(GATE, data); else state.docs.delete(GATE);
    const response = await login(EMAIL, PASSWORD);
    expect(response.status).toBe(503);
    expect((await response.json()).error).toBe("Check-in is not open yet.");
    const unsigned = signSession({ ...gate, secret: "" });
    expect((await GET(request("GET", undefined, { cookie: `${FINALS_SESSION_COOKIE}=${unsigned}` }))).status).toBe(401);
  });
  it("never logs the password", async () => {
    state.failLimiter = true;
    await login(EMAIL, PASSWORD);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(PASSWORD);
  });
  it("locks the device", async () => {
    expect((await lock(request("DELETE", {}))).headers.get("set-cookie")).toContain("Max-Age=0");
  });
});

describe("session cookie", () => {
  const status = async (value: string) => (await GET(request("GET", undefined, { cookie: `${FINALS_SESSION_COOKIE}=${value}` }))).status;
  const forge = (payload: object, secret = gate.secret, context = "ascent-finals-session.") => {
    const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${encoded}.${createHmac("sha256", Buffer.from(secret, "hex")).update(context + encoded).digest("base64url")}`;
  };
  it("rejects tampered, expired and malformed cookies", async () => {
    const [payload, mac] = cookie.split(".");
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    expect(await status(forge(data))).toBe(200);
    const longer = Buffer.from(JSON.stringify({ ...data, exp: data.exp + 60 })).toString("base64url");
    const far = { ...data, exp: data.exp + 10 * 24 * 3600 };
    for (const value of [`${longer}.${mac}`, `${payload}.`, payload, `${payload}.${mac}.x`, "x".repeat(3000), forge(data, "0".repeat(64)), forge(data, gate.secret, ""), forge(far), forge({ ...data, sid: 1 }), forge({ ...data, email: "other@example.test" }), forge({ ...data, v: 2 }), signSession(gate, Date.now() - 19 * 3600 * 1000)]) {
      expect(await status(value)).toBe(401);
    }
  });
  it("signs every device out when the login changes", async () => {
    expect(await status(cookie)).toBe(200);
    const next = await createGate(EMAIL, PASSWORD);
    state.docs.set(GATE, next);
    vi.useFakeTimers({ now: Date.now() + 31_000 });
    try {
      expect(await status(cookie)).toBe(401);
      expect(await status(signSession(parseGate(next)!))).toBe(200);
    } finally { vi.useRealTimers(); }
  });
  it("caches the gate for polls, but never refuses on a cached one", async () => {
    await status(cookie);
    const reads = state.gateReads;
    await status(cookie);
    expect(state.gateReads).toBe(reads);
    const next = await createGate(EMAIL, PASSWORD);
    state.docs.set(GATE, next);
    expect(await status(signSession(parseGate(next)!))).toBe(200);
  });
});

describe("separation from the admin area", () => {
  it("accepts an existing admin session without the finals login", async () => {
    state.verifySessionCookie.mockResolvedValue({ uid: "admin-1", email: "admin@example.test", ascent_admin: true, ascent_admin_role: "reviewer" });
    const response = await mark(true, { cookie: `${ADMIN_SESSION_COOKIE}=admin` });
    expect((await response.json()).person.marks.goodies.by).toBe("admin@example.test");
    expect(history("01")[0]).toMatchObject({ via: "admin", actor_uid: "admin-1", actor_sid: null });
    expect((await mark(true, { cookie: `${ADMIN_SESSION_COOKIE}=admin`, headers: { origin: "https://evil.test" } })).status).toBe(403);
  });
  it("never lets a finals cookie through requireAdminSession or an admin route", async () => {
    for (const name of [FINALS_SESSION_COOKIE, ADMIN_SESSION_COOKIE]) {
      jar.value = { [name]: cookie };
      await expect(requireAdminSession()).rejects.toThrow("redirect /admin-page-login");
      const response = await adminTags(
        request("PATCH", { csrfToken: "t", tags: [], expectedRevision: 0 }, { cookie: `${name}=${cookie}; ${ADMIN_CSRF_COOKIE}=t` }, "/api/admin/registrations/x/operations"),
        { params: { id: "x" } },
      );
      expect(response.status).toBe(401);
    }
  });
});

describe("scanning a ticket at the door", () => {
  const scanCode = (code: unknown, options?: Options) =>
    scan(request("POST", { code }, options, "/api/admin-finals/scan"));

  it("marks arrived and goodies together, from one scan", async () => {
    const response = await scanCode(await signTicket("01"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.person).toMatchObject({ id: "01", name: "Person 1" });
    expect(body.applied.sort()).toEqual(["arrived", "goodies"]);
    expect(Object.keys(body.person.marks).sort()).toEqual(["arrived", "goodies"]);
    expect(body.person.marks.goodies.by).toBe(EMAIL);
    expect(history("01")[0]).toMatchObject({ action: "scan", by: EMAIL });
  });

  it("says a second scan changed nothing, so nobody gets two goodie bags", async () => {
    const code = await signTicket("01");
    await scanCode(code);
    state.clock += 60;
    const body = await (await scanCode(code)).json();
    expect(body.success).toBe(true);
    expect(body.applied).toEqual([]);
    // The first scan's time survives: a repeat is not a re-mark. Read from the
    // stored document, because the fake timestamps here do not serialise.
    expect(state.docs.get("finalist_checkins/01")!.marks).toMatchObject({
      arrived: { at: { seconds: 1_000 }, by: EMAIL },
    });
    expect(history("01")).toHaveLength(1);
  });

  it("finishes what a half-done check-in left, without disturbing the rest", async () => {
    await mark(true, undefined, "01");
    const body = await (await scanCode(await signTicket("01"))).json();
    expect(body.applied).toEqual(["arrived"]);
    expect(Object.keys(body.person.marks).sort()).toEqual(["arrived", "goodies"]);
  });

  it("refuses a code we never issued, and marks nobody", async () => {
    const real = await signTicket("01");
    // Same shape, same person, one character of the signature changed.
    const forged = real.slice(0, -1) + (real.endsWith("A") ? "B" : "A");
    expect((await scanCode(forged)).status).toBe(422);
    expect((await scanCode("A26-01-AAAAAAAAAA")).status).toBe(422);
    expect((await scanCode("not a ticket")).status).toBe(422);
    expect((await scanCode(null)).status).toBe(422);
    expect(state.docs.get("finalist_checkins/01")!.marks).toEqual({});
  });

  it("answers 404 for a ticket signed for someone not on the list", async () => {
    expect((await scanCode(await signTicket("09"))).status).toBe(404);
  });

  it("needs a session, and refuses a cross-site post", async () => {
    const code = await signTicket("01");
    expect((await scanCode(code, { cookie: "" })).status).toBe(401);
    expect((await scanCode(code, { headers: { "x-ascent-finals": null } })).status).toBe(403);
    expect(state.docs.get("finalist_checkins/01")!.marks).toEqual({});
  });
});
