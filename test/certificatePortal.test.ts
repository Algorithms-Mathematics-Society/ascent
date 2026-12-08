import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  const snap = (path: string) => {
    const value = store.get(path);
    return {
      exists: value !== undefined,
      id: path.split("/").pop(),
      data: () => (value ? { ...value } : undefined),
    };
  };
  // Refs carry their path plus get/set for non-transactional reads and writes.
  // Every read is logged: "get:<path>" and "getAll:<paths>" outside a
  // transaction, "tx:<path>" for each document read inside one.
  const reads: string[] = [];
  const ref = (path: string) => ({
    path,
    get: async () => {
      reads.push(`get:${path}`);
      return snap(path);
    },
    set: async (data: Record<string, unknown>) => {
      store.set(path, { ...data });
    },
  });
  const db = {
    collection: (name: string) => ({
      get: async () => {
        reads.push(`get:${name}`);
        return { docs: [...store.keys()].filter(path => path.startsWith(`${name}/`) && path.split("/").length === 2).map(path => ({ ...snap(path), id: path.split("/")[1] })) };
      },
      doc: (id: string) => ref(`${name}/${id}`),
    }),
    getAll: async (...refs: { path: string }[]) => {
      reads.push(`getAll:${refs.map((r) => r.path).join(",")}`);
      // Yield first, like a network read, so concurrent callers overlap.
      await new Promise((resolve) => setTimeout(resolve, 5));
      return refs.map((r) => snap(r.path));
    },
    transactions: 0,
    // Set to n to make the next transaction abort n times after running its
    // callback (writes discarded), like an SDK retry after contention.
    abortNext: 0,
    attempts: 0,
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      db.transactions++;
      while (db.abortNext > 0) {
        db.abortNext--;
        const before = new Map(store);
        db.attempts++;
        await fn(makeTx());
        store.clear();
        for (const [key, value] of before) store.set(key, value);
      }
      db.attempts++;
      return fn(makeTx());
    },
  };
  function makeTx() {
    return {
        get: async (r: { path: string }) => {
          reads.push(`tx:${r.path}`);
          return snap(r.path);
        },
        getAll: async (...refs: { path: string }[]) => {
          for (const r of refs) reads.push(`tx:${r.path}`);
          return refs.map((r) => snap(r.path));
        },
        set: (r: { path: string }, data: Record<string, unknown>) => {
          store.set(r.path, { ...data });
        },
        create: (r: { path: string }, data: Record<string, unknown>) => {
          store.set(r.path, { ...data });
        },
        update: (r: { path: string }, data: Record<string, unknown>) => {
          store.set(r.path, { ...store.get(r.path), ...data });
        },
        delete: (r: { path: string }) => {
          store.delete(r.path);
        },
      };
  }
  return {
    store,
    db,
    reads,
    pending: [] as Promise<unknown>[],
    verifyBot: vi.fn(),
    send: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: mocks.db }));
vi.mock("@vercel/functions", () => ({
  waitUntil: (promise: Promise<unknown>) => {
    mocks.pending.push(promise);
  },
}));
vi.mock("@/lib/botProtection", () => ({
  verifyBot: mocks.verifyBot,
  clientIp: (request: Request) =>
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown",
}));
vi.mock("@/lib/email/resend", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/email/resend")>()),
  sendResendEmail: mocks.send,
}));

import {
  CERTIFICATE_COOKIE,
  CERTIFICATE_SESSION_TTL_SECONDS,
  certificateCodeMatches,
  hashCertificateCode,
  normalizeCertificateCode,
  signCertificateSession,
  verifyCertificateSession,
} from "../src/lib/certificates/tokens";
import {
  assembleCertificateFile,
  certificateFilename,
  certificateNameSlug,
  chunkBytes,
  CertificateIntegrityError,
  parseRecipient,
} from "../src/lib/certificates/data";
import { POST as requestCode } from "../src/app/api/certificates/code/route";
import { POST as verifyCode } from "../src/app/api/certificates/verify/route";
import { GET as me } from "../src/app/api/certificates/me/route";
import { GET as previewList } from "../src/app/api/certificates/preview/route";
import { GET as download } from "../src/app/api/certificates/download/route";
import { DELETE as signOut } from "../src/app/api/certificates/session/route";

const EMAIL = "qualifier@example.test";
const emailHash = createHash("sha256").update(EMAIL).digest("hex");
const FILE = Buffer.from("PNG-bytes-for-a-test-certificate-0123456789");
const recipientDoc = {
  edition: "ascent-2026",
  round: 1,
  rank: 7,
  name: "Kushal Kumar Putti",
  verification_code: "5JHT-G97D",
  file_id: "ascent-2026-r1-007",
  file_bytes: FILE.byteLength,
  file_sha256: createHash("sha256").update(FILE).digest("hex"),
  chunk_count: 2,
  content_type: "image/png",
};

function seedRecipient() {
  mocks.store.set(`certificate_recipients/${emailHash}`, { ...recipientDoc });
  mocks.store.set("certificate_file_chunks/ascent-2026-r1-007_0", {
    file_id: "ascent-2026-r1-007",
    index: 0,
    data: FILE.subarray(0, 20),
  });
  mocks.store.set("certificate_file_chunks/ascent-2026-r1-007_1", {
    file_id: "ascent-2026-r1-007",
    index: 1,
    data: new Uint8Array(FILE.subarray(20)),
  });
}
function post(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new NextRequest(`https://ascent.test${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      origin: "https://ascent.test",
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.9",
      ...headers,
    },
  });
}
function get(path: string, cookie?: string) {
  return new NextRequest(`https://ascent.test${path}`, {
    headers: cookie ? { cookie: `${CERTIFICATE_COOKIE}=${cookie}` } : {},
  });
}
async function flush() {
  await Promise.all(mocks.pending.splice(0));
}
function storeCode(code: string, extra: Record<string, unknown> = {}) {
  mocks.store.set(`certificate_codes/${emailHash}`, {
    code_hash: hashCertificateCode(emailHash, code),
    expires_at: Date.now() + 600000,
    attempts: 0,
    created_at: Date.now(),
    ...extra,
  });
}

beforeEach(async () => {
  mocks.store.clear();
  mocks.reads.length = 0;
  mocks.db.transactions = 0;
  mocks.db.abortNext = 0;
  mocks.db.attempts = 0;
  mocks.pending.length = 0;
  (await import("@/lib/certificates/data")).clearCertificateCaches();
  vi.resetAllMocks();
  mocks.verifyBot.mockResolvedValue({ ok: true });
  mocks.send.mockResolvedValue("email-id");
  vi.stubEnv(
    "CANDIDATE_STATUS_SECRET",
    "test-only-status-secret-with-at-least-32-characters",
  );
  vi.stubEnv("RESEND_API_KEY", "re_test_key");
  vi.stubEnv("RESEND_FROM_EMAIL", "Ascent <team@amshq.in>");
  vi.stubEnv("SITE_URL", "https://ascent.test");
});
afterEach(() => vi.unstubAllEnvs());

describe("certificate session tokens", () => {
  it("round-trips and rejects wrong purpose, tampering and expiry", () => {
    const now = Date.now();
    const { token, claims } = signCertificateSession(emailHash, now);
    expect(verifyCertificateSession(token, now)).toEqual(claims);
    expect(
      verifyCertificateSession(
        token,
        now + CERTIFICATE_SESSION_TTL_SECONDS * 1000,
      ),
    ).toBeNull();
    const [body, signature] = token.split(".");
    for (const bad of [
      null,
      "",
      `${body}.bad`,
      `A${body.slice(1)}.${signature}`,
      `${token}.x`,
      "x".repeat(1001),
    ]) {
      expect(verifyCertificateSession(bad, now)).toBeNull();
    }
    const forged = Buffer.from(
      JSON.stringify({ ...claims, purpose: "session" }),
    ).toString("base64url");
    expect(verifyCertificateSession(`${forged}.${signature}`, now)).toBeNull();
  });
  it("uses a key derived for certificates, not the raw status secret", async () => {
    const { signStatusToken, verifyStatusToken } =
      await import("../src/lib/candidate/tokens");
    const { token } = signCertificateSession(emailHash);
    expect(verifyStatusToken(token, "session")).toBeNull();
    expect(
      verifyCertificateSession(
        signStatusToken("session", "student", emailHash).token,
      ),
    ).toBeNull();
  });
  it("fails closed without a secret", () => {
    const { token } = signCertificateSession(emailHash);
    vi.stubEnv("CANDIDATE_STATUS_SECRET", "short");
    expect(verifyCertificateSession(token)).toBeNull();
    expect(() => signCertificateSession(emailHash)).toThrow();
  });
});

describe("certificate code hashing", () => {
  it("matches only the same email and code", () => {
    const stored = hashCertificateCode(emailHash, "012345");
    expect(certificateCodeMatches(stored, emailHash, "012345")).toBe(true);
    expect(certificateCodeMatches(stored, emailHash, "012346")).toBe(false);
    expect(certificateCodeMatches(stored, "b".repeat(64), "012345")).toBe(
      false,
    );
    expect(certificateCodeMatches("short", emailHash, "012345")).toBe(false);
    expect(certificateCodeMatches(undefined, emailHash, "012345")).toBe(false);
  });
  it("normalizes six-digit codes only", () => {
    expect(normalizeCertificateCode(" 012 345 ")).toBe("012345");
    for (const bad of ["12345", "1234567", "abcdef", 123456, null])
      expect(normalizeCertificateCode(bad)).toBeNull();
  });
});

describe("certificate filenames", () => {
  it("slugs names to ASCII and is never empty", () => {
    expect(certificateFilename("Kushal Kumar Putti")).toBe(
      "Ascent-26-Round-1-Certificate-Kushal-Kumar-Putti.png",
    );
    expect(certificateNameSlug("  José  Ñúñez-O'Brien ")).toBe(
      "Jose-Nunez-O-Brien",
    );
    expect(certificateNameSlug("आरव")).toBe("Participant");
    expect(certificateNameSlug("---")).toBe("Participant");
    expect(certificateNameSlug('a"; filename=evil.exe\r\n')).toBe(
      "a-filename-evil-exe",
    );
    expect(certificateNameSlug("x".repeat(300))).toHaveLength(80);
  });
});

describe("certificate file assembly", () => {
  const recipient = parseRecipient(recipientDoc)!;
  const chunk = (index: number, data: unknown) => ({
    exists: true,
    data: () => ({ file_id: recipient.fileId, index, data }),
  });
  it("accepts Buffer, Uint8Array and Bytes-like chunk data", () => {
    const bytesLike = { toUint8Array: () => new Uint8Array(FILE.subarray(20)) };
    expect(
      assembleCertificateFile(recipient, [
        chunk(0, FILE.subarray(0, 20)),
        chunk(1, bytesLike),
      ]).equals(FILE),
    ).toBe(true);
    expect(chunkBytes("not bytes")).toBeNull();
  });
  it("detects sha256, length, ordering and missing chunk mismatches", () => {
    const tampered = Buffer.from(FILE.subarray(20));
    tampered[0] ^= 1;
    const cases = [
      [[chunk(0, FILE.subarray(0, 20)), chunk(1, tampered)], "sha256"],
      [[chunk(0, FILE.subarray(0, 20)), chunk(1, FILE.subarray(21))], "length"],
      [
        [chunk(1, FILE.subarray(20)), chunk(0, FILE.subarray(0, 20))],
        "chunk_missing",
      ],
      [
        [
          chunk(0, FILE.subarray(0, 20)),
          { exists: false, data: () => undefined },
        ],
        "chunk_missing",
      ],
      [[chunk(0, FILE)], "chunk_count"],
    ] as const;
    for (const [chunks, reason] of cases) {
      expect(() => assembleCertificateFile(recipient, chunks as never)).toThrow(
        CertificateIntegrityError,
      );
      try {
        assembleCertificateFile(recipient, chunks as never);
      } catch (error) {
        expect((error as CertificateIntegrityError).reason).toBe(reason);
      }
    }
  });
  it("rejects malformed recipient documents", () => {
    expect(parseRecipient({ ...recipientDoc, round: 2 })).toBeNull();
    expect(parseRecipient({ ...recipientDoc, chunk_count: 0 })).toBeNull();
    expect(parseRecipient({ ...recipientDoc, file_id: "../x" })).toBeNull();
  });
});

describe("POST /api/certificates/code", () => {
  it("returns an identical 202 for known and unknown emails and only emails the known one", async () => {
    seedRecipient();
    const known = await requestCode(
      post("/api/certificates/code", {
        email: EMAIL.toUpperCase(),
        botToken: "t",
      }),
    );
    const unknown = await requestCode(
      post("/api/certificates/code", {
        email: "stranger@example.test",
        botToken: "t",
      }),
    );
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(await known.json()).toEqual(await unknown.json());
    expect(known.headers.get("cache-control")).toBe("private, no-store");
    await flush();
    expect(mocks.send).toHaveBeenCalledOnce();
    const [, payload, key] = mocks.send.mock.calls[0];
    const code = payload.subject.match(/(\d{6})$/)[1];
    expect(payload.to).toBe(EMAIL);
    expect(payload.text).toContain("It expires in 10 minutes.");
    expect(payload.text).toContain("https://ascent.test/certificate");
    expect(key).toMatch(
      new RegExp(`^ascent-2026/certificate-code/${emailHash}/`),
    );
    const stored = mocks.store.get(`certificate_codes/${emailHash}`)!;
    expect(stored.attempts).toBe(0);
    expect(stored.code_hash).not.toContain(code);
    expect(certificateCodeMatches(stored.code_hash, emailHash, code)).toBe(
      true,
    );
    expect(
      [...mocks.store.keys()].some(
        (k) => k.startsWith("certificate_codes/") && !k.endsWith(emailHash),
      ),
    ).toBe(false);
  });
  it("swallows delivery failures after the response", async () => {
    seedRecipient();
    mocks.send.mockRejectedValue(new Error("provider_timeout"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      (
        await requestCode(
          post("/api/certificates/code", { email: EMAIL, botToken: "t" }),
        )
      ).status,
    ).toBe(202);
    await expect(flush()).resolves.toBeUndefined();
    expect(error.mock.calls.flat().join(" ")).not.toContain(EMAIL);
    error.mockRestore();
  });
  it("still answers 202 over the per-email limit without sending more", async () => {
    seedRecipient();
    for (let i = 0; i < 6; i++)
      expect(
        (
          await requestCode(
            post("/api/certificates/code", { email: EMAIL, botToken: "t" }),
          )
        ).status,
      ).toBe(202);
    await flush();
    expect(mocks.send).toHaveBeenCalledTimes(5);
  });
  it("validates origin, email, bot check and configuration", async () => {
    expect(
      (
        await requestCode(
          post(
            "/api/certificates/code",
            { email: EMAIL },
            { origin: "https://evil.test" },
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await requestCode(
          post("/api/certificates/code", { email: "nope", botToken: "t" }),
        )
      ).status,
    ).toBe(400);
    mocks.verifyBot.mockResolvedValueOnce({
      ok: false,
      status: 429,
      error: "Too many requests.",
    });
    expect(
      (
        await requestCode(
          post("/api/certificates/code", { email: EMAIL, botToken: "t" }),
        )
      ).status,
    ).toBe(429);
    expect(mocks.verifyBot).toHaveBeenLastCalledWith(
      expect.anything(),
      "t",
      "certificate_code",
    );
    vi.stubEnv("CANDIDATE_STATUS_SECRET", "");
    expect(
      (
        await requestCode(
          post("/api/certificates/code", { email: EMAIL, botToken: "t" }),
        )
      ).status,
    ).toBe(503);
  });
});

describe("POST /api/certificates/verify and session routes", () => {
  it("counts wrong codes and locks after five attempts", async () => {
    seedRecipient();
    storeCode("123456");
    for (let i = 1; i <= 5; i++) {
      const response = await verifyCode(
        post("/api/certificates/verify", { email: EMAIL, code: "654321" }),
      );
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: "That code is incorrect or has expired. Request a new one.",
      });
      expect(mocks.store.get(`certificate_codes/${emailHash}`)!.attempts).toBe(
        i,
      );
    }
    const locked = await verifyCode(
      post("/api/certificates/verify", { email: EMAIL, code: "123456" }),
    );
    expect(locked.status).toBe(401);
    expect(locked.headers.get("set-cookie")).toBeNull();
  });
  it("rejects expired and malformed codes", async () => {
    seedRecipient();
    storeCode("123456", { expires_at: Date.now() - 1 });
    expect(
      (
        await verifyCode(
          post("/api/certificates/verify", { email: EMAIL, code: "123456" }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await verifyCode(
          post("/api/certificates/verify", { email: EMAIL, code: "12345" }),
        )
      ).status,
    ).toBe(400);
  });
  it("issues a session for a correct code, consumes it, then serves me and the PNG", async () => {
    seedRecipient();
    storeCode("123456");
    const response = await verifyCode(
      post("/api/certificates/verify", { email: EMAIL, code: "123 456" }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.certificate).toEqual({
      name: "Kushal Kumar Putti",
      rank: 7,
      verificationCode: "5JHT-G97D",
      verifyUrl: "https://ascent.amshq.in/v/5JHT-G97D",
      filename: "Ascent-26-Round-1-Certificate-Kushal-Kumar-Putti.png",
      issuedOn: "11 November 2026",
    });
    expect(mocks.store.has(`certificate_codes/${emailHash}`)).toBe(false);
    const cookie = response.cookies.get(CERTIFICATE_COOKIE)!;
    expect(cookie).toMatchObject({
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      maxAge: 1800,
    });
    expect(
      (
        await verifyCode(
          post("/api/certificates/verify", { email: EMAIL, code: "123456" }),
        )
      ).status,
    ).toBe(401);

    const session = await me(get("/api/certificates/me", cookie.value));
    expect(session.status).toBe(200);
    expect((await session.json()).certificate).toEqual(body.certificate);
    expect((await me(get("/api/certificates/me"))).status).toBe(401);

    const file = await download(
      get("/api/certificates/download", cookie.value),
    );
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/png");
    expect(file.headers.get("content-disposition")).toBe(
      'attachment; filename="Ascent-26-Round-1-Certificate-Kushal-Kumar-Putti.png"',
    );
    expect(file.headers.get("content-length")).toBe(String(FILE.byteLength));
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await file.arrayBuffer()).equals(FILE)).toBe(true);
    const inline = await download(
      get("/api/certificates/download?disposition=inline", cookie.value),
    );
    expect(inline.headers.get("content-disposition")).toMatch(/^inline; /);
    // Signed out: the preview gets a JSON 401, a real download goes back to the portal.
    expect(
      (await download(get("/api/certificates/download?disposition=inline"))).status,
    ).toBe(401);
    const bounced = await download(get("/api/certificates/download"));
    expect(bounced.status).toBe(303);
    expect(new URL(bounced.headers.get("location")!).pathname + new URL(bounced.headers.get("location")!).search).toBe(
      "/certificate?expired=1",
    );

    (await import("@/lib/certificates/data")).clearCertificateFileCache();
    mocks.store.set("certificate_file_chunks/ascent-2026-r1-007_1", {
      file_id: "ascent-2026-r1-007",
      index: 1,
      data: Buffer.alloc(FILE.byteLength - 20),
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      (await download(get("/api/certificates/download", cookie.value))).status,
    ).toBe(500);
    error.mockRestore();

    const cleared = await signOut(
      new NextRequest("https://ascent.test/api/certificates/session", {
        method: "DELETE",
        headers: { origin: "https://ascent.test" },
      }),
    );
    expect(cleared.status).toBe(200);
    expect(cleared.cookies.get(CERTIFICATE_COOKIE)).toMatchObject({
      value: "",
      maxAge: 0,
    });
    expect(
      (
        await signOut(
          new NextRequest("https://ascent.test/api/certificates/session", {
            method: "DELETE",
          }),
        )
      ).status,
    ).toBe(403);
  });
  it("limits verification attempts per IP", async () => {
    for (let i = 0; i < 30; i++)
      await verifyCode(
        post("/api/certificates/verify", { email: EMAIL, code: "000000" }),
      );
    expect(
      (
        await verifyCode(
          post("/api/certificates/verify", { email: EMAIL, code: "000000" }),
        )
      ).status,
    ).toBe(429);
  });
});

describe("burst-safe rate limits", () => {
  it("keeps every certificate ceiling exact across its shards", async () => {
    const { shardCapacity } = await import("../src/lib/rateLimit");
    const codes = await import("../src/lib/certificates/codes");
    const windows = [
      [codes.CERTIFICATE_DAILY_WINDOW, 2000, 20],
      [codes.certificateVerifyIpWindow("ip"), 200, 20],
      [codes.certificateEmailWindow(emailHash), 5, 1],
    ] as const;
    for (const [window, total, shards] of windows) {
      expect(window.shards ?? 1).toBe(shards);
      expect(shardCapacity(window) * shards).toBe(total);
    }
    expect(shardCapacity({ collection: "c", key: "k", maxCount: 200, windowMs: 1, shards: 16 }) * 16).toBeLessThanOrEqual(200);
  });
  it("shards the daily ceiling without raising the total", async () => {
    const { consumeSlidingWindows, CERTIFICATE_DAILY_WINDOW } = {
      ...(await import("../src/lib/rateLimit")),
      ...(await import("../src/lib/certificates/codes")),
    };
    let turn = 0;
    const roundRobin = () => (turn++ % 20) / 20;
    let accepted = 0;
    for (let i = 0; i < 2100; i++) {
      const { overLimitIndex } = await consumeSlidingWindows(
        mocks.db as never,
        [CERTIFICATE_DAILY_WINDOW],
        roundRobin,
      );
      if (overLimitIndex < 0) accepted++;
    }
    expect(accepted).toBe(2000);
    const shards = [...mocks.store.entries()].filter(([key]) =>
      key.startsWith("_rate_limits_certificate_daily/"),
    );
    expect(shards).toHaveLength(20);
    for (const [key, value] of shards) {
      expect(key).toMatch(/\/all_s\d+$/);
      expect((value.timestamps as number[]).length).toBe(100);
    }
    expect(mocks.store.has("_rate_limits_certificate_daily/all")).toBe(false);
  });
  it("re-picks the shard on every transaction retry", async () => {
    const { consumeSlidingWindows, CERTIFICATE_DAILY_WINDOW } = {
      ...(await import("../src/lib/rateLimit")),
      ...(await import("../src/lib/certificates/codes")),
    };
    const picks = [0.1, 0.5, 0.95]; // shards 2, 10, 19
    const random = vi.fn(() => picks.shift()!);
    mocks.db.abortNext = 2;
    expect(
      (await consumeSlidingWindows(mocks.db as never, [CERTIFICATE_DAILY_WINDOW], random)).overLimitIndex,
    ).toBe(-1);
    expect(mocks.db.attempts).toBe(3);
    expect(random).toHaveBeenCalledTimes(3);
    const touched = [...mocks.store.keys()].filter((key) =>
      key.startsWith("_rate_limits_certificate_daily/"),
    );
    // Only the final attempt's shard holds the slot; the aborted ones left nothing.
    expect(touched).toEqual(["_rate_limits_certificate_daily/all_s19"]);
    expect(mocks.reads).toEqual([
      "tx:_rate_limits_certificate_daily/all_s2",
      "tx:_rate_limits_certificate_daily/all_s10",
      "tx:_rate_limits_certificate_daily/all_s19",
    ]);
  });
  it("answers 429 from a full daily shard and sends nothing, in one transaction with the email window", async () => {
    seedRecipient();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.35); // shard 7
    mocks.store.set("_rate_limits_certificate_daily/all_s7", {
      timestamps: Array.from({ length: 100 }, () => Date.now()),
    });
    const busy = await requestCode(
      post("/api/certificates/code", { email: EMAIL, botToken: "t" }),
    );
    expect(busy.status).toBe(429);
    expect(mocks.db.transactions).toBe(1);
    // The per-email slot is still spent, as when the windows ran one by one.
    expect(
      (
        mocks.store.get(`_rate_limits_certificate_email/${emailHash}`)!
          .timestamps as number[]
      ).length,
    ).toBe(1);
    random.mockReturnValue(0.05); // shard 1 has room
    expect(
      (
        await requestCode(
          post("/api/certificates/code", { email: EMAIL, botToken: "t" }),
        )
      ).status,
    ).toBe(202);
    await flush();
    expect(mocks.send).toHaveBeenCalledOnce();
    random.mockRestore();
  });
  it("does not spend a daily slot once the email window is full, nor any slot when the bot check fails", async () => {
    mocks.store.set(`_rate_limits_certificate_email/${emailHash}`, {
      timestamps: Array.from({ length: 5 }, () => Date.now()),
    });
    expect(
      (
        await requestCode(
          post("/api/certificates/code", { email: EMAIL, botToken: "t" }),
        )
      ).status,
    ).toBe(202);
    mocks.verifyBot.mockResolvedValueOnce({
      ok: false,
      status: 400,
      error: "Verification failed.",
    });
    expect(
      (
        await requestCode(
          post("/api/certificates/code", {
            email: "other@example.test",
            botToken: "t",
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      [...mocks.store.keys()].filter((key) =>
        key.startsWith("_rate_limits_certificate_daily/"),
      ),
    ).toEqual([]);
    await flush();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("verify round trips", () => {
  it("reads the recipient inside the one verify transaction and primes the session cache", async () => {
    seedRecipient();
    storeCode("123456");
    const response = await verifyCode(
      post("/api/certificates/verify", { email: EMAIL, code: "123456" }),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).certificate.name).toBe("Kushal Kumar Putti");
    // The IP slot, then the per-user redemption: two small transactions.
    expect(mocks.db.transactions).toBe(2);
    const ipReads = mocks.reads.filter((read) => read.startsWith("tx:_rate_limits_certificate_verify/"));
    expect(ipReads).toHaveLength(1);
    expect(mocks.reads.indexOf(ipReads[0])).toBe(0);
    expect(mocks.reads.slice(1)).toEqual([
      `tx:_rate_limits_certificate_failures/${emailHash}`,
      `tx:certificate_codes/${emailHash}`,
      `tx:certificate_recipients/${emailHash}`,
      `tx:round2_results/${emailHash}`,
      `tx:round2_certificate_recipients/${emailHash}`,
      `tx:certificate_organizers/${emailHash}`,
    ]);
    expect(mocks.reads).toContain(`tx:certificate_recipients/${emailHash}`);
    expect(mocks.reads).toContain(`tx:certificate_codes/${emailHash}`);
    expect(mocks.reads.filter((read) => !read.startsWith("tx:"))).toEqual([]);
    // /me right after verify serves the certificate from the warm cache. A
    // missing Round 2 result is never cached, so that one read repeats.
    mocks.reads.length = 0;
    const cookie = response.cookies.get(CERTIFICATE_COOKIE)!.value;
    expect((await me(get("/api/certificates/me", cookie))).status).toBe(200);
    expect(mocks.reads).toEqual([`get:round2_results/${emailHash}`, `get:round2_certificate_recipients/${emailHash}`, `get:certificate_organizers/${emailHash}`]);
  });
  it("records a wrong guess in the same transaction and enforces the failure cap", async () => {
    storeCode("123456");
    for (let i = 0; i < 10; i++)
      expect(
        (
          await verifyCode(
            post("/api/certificates/verify", { email: EMAIL, code: "000000" }),
          )
        ).status,
      ).toBe(401);
    expect(mocks.db.transactions).toBe(20);
    expect(
      (
        mocks.store.get(`_rate_limits_certificate_failures/${emailHash}`)!
          .timestamps as number[]
      ).length,
    ).toBe(10);
    storeCode("123456");
    const capped = await verifyCode(
      post("/api/certificates/verify", { email: EMAIL, code: "123456" }),
    );
    expect(capped.status).toBe(429);
    // The cap leaves the fresh code untouched.
    expect(mocks.store.get(`certificate_codes/${emailHash}`)!.attempts).toBe(0);
  });
  it("spends an IP slot on malformed requests, answers 429 first when over, and skips redemption", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const ipKey = `_rate_limits_certificate_verify/${createHash("sha256").update("203.0.113.9").digest("hex")}_s0`;
    expect(
      (await verifyCode(post("/api/certificates/verify", { email: "x" }))).status,
    ).toBe(400);
    expect((mocks.store.get(ipKey)!.timestamps as number[]).length).toBe(1);
    mocks.store.set(ipKey, {
      timestamps: Array.from({ length: 10 }, () => Date.now()),
    });
    expect(
      (await verifyCode(post("/api/certificates/verify", { email: "x" }))).status,
    ).toBe(429);
    seedRecipient();
    storeCode("123456");
    expect(
      (
        await verifyCode(
          post("/api/certificates/verify", { email: EMAIL, code: "123456" }),
        )
      ).status,
    ).toBe(429);
    // Refused at the IP: the redemption never ran, so nothing per-user was read.
    expect(mocks.store.has(`certificate_codes/${emailHash}`)).toBe(true);
    expect(mocks.store.get(`certificate_codes/${emailHash}`)!.attempts).toBe(0);
    expect(mocks.store.has(`_rate_limits_certificate_failures/${emailHash}`)).toBe(false);
    expect(mocks.reads.filter((read) => read.includes(emailHash))).toEqual([]);
    random.mockRestore();
  });
  it("burns the code but issues no session when the recipient record is invalid", async () => {
    storeCode("123456");
    mocks.store.set(`certificate_recipients/${emailHash}`, {
      ...recipientDoc,
      round: 2,
    });
    const response = await verifyCode(
      post("/api/certificates/verify", { email: EMAIL, code: "123456" }),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(mocks.store.has(`certificate_codes/${emailHash}`)).toBe(false);
  });
});

describe("verify failures", () => {
  it("logs a PII-free line and answers 503 when Firestore fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const original = mocks.db.runTransaction;
    let calls = 0;
    mocks.db.runTransaction = (async (fn: never) => {
      if (++calls === 2) throw new Error("ABORTED: Transaction lock timeout.");
      return original(fn);
    }) as typeof original;
    try {
      const response = await verifyCode(
        post("/api/certificates/verify", { email: EMAIL, code: "123456" }),
      );
      expect(response.status).toBe(503);
      const line = JSON.parse(error.mock.calls.at(-1)![0] as string);
      expect(line).toMatchObject({
        scope: "certificates",
        event: "verify_failed",
        actorId: emailHash.slice(0, 16),
        status: "failed",
      });
      expect(line.reqId).toMatch(/^[a-f0-9]{16}$/);
      const text = error.mock.calls.flat().join(" ");
      expect(text).not.toContain(EMAIL);
      expect(text).not.toContain("123456");
      expect(text).not.toContain("203.0.113.9");
      expect(text).not.toContain(emailHash);
    } finally {
      mocks.db.runTransaction = original;
      error.mockRestore();
    }
  });
});

describe("warm-instance caches", () => {
  it("shares one in-flight chunk read between concurrent misses and caches only verified files", async () => {
    const data = await import("../src/lib/certificates/data");
    seedRecipient();
    const recipient = parseRecipient(recipientDoc)!;
    const files = await Promise.all([
      data.loadCertificateFile(recipient),
      data.loadCertificateFile(recipient),
      data.loadCertificateFile(recipient),
    ]);
    expect(mocks.reads.filter((read) => read.startsWith("getAll:"))).toHaveLength(1);
    for (const file of files) expect(file.equals(FILE)).toBe(true);
    await data.loadCertificateFile(recipient);
    expect(mocks.reads.filter((read) => read.startsWith("getAll:"))).toHaveLength(1);

    data.clearCertificateCaches();
    mocks.reads.length = 0;
    mocks.store.set("certificate_file_chunks/ascent-2026-r1-007_1", {
      file_id: "ascent-2026-r1-007",
      index: 1,
      data: Buffer.alloc(FILE.byteLength - 20),
    });
    const failed = await Promise.allSettled([
      data.loadCertificateFile(recipient),
      data.loadCertificateFile(recipient),
    ]);
    expect(failed.map((result) => result.status)).toEqual(["rejected", "rejected"]);
    expect(mocks.reads).toHaveLength(1);
    seedRecipient();
    expect((await data.loadCertificateFile(recipient)).equals(FILE)).toBe(true);
    expect(mocks.reads).toHaveLength(2);
  });
  it("caches a recipient for 60 seconds, shares concurrent misses and never caches a miss", async () => {
    const data = await import("../src/lib/certificates/data");
    expect(await data.getCachedCertificateRecipient(emailHash)).toBeNull();
    seedRecipient();
    const [a, b] = await Promise.all([
      data.getCachedCertificateRecipient(emailHash),
      data.getCachedCertificateRecipient(emailHash),
    ]);
    expect(a).toEqual(b);
    expect(a?.name).toBe("Kushal Kumar Putti");
    const recipientReads = () =>
      mocks.reads.filter((read) => read === `get:certificate_recipients/${emailHash}`).length;
    expect(recipientReads()).toBe(2); // the miss, then one shared read
    await data.getCachedCertificateRecipient(emailHash);
    expect(recipientReads()).toBe(2);
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 61_000);
    await data.getCachedCertificateRecipient(emailHash);
    expect(recipientReads()).toBe(3);
    clock.mockRestore();
    expect(await data.getCachedCertificateRecipient("not-a-hash")).toBeNull();
  });
  it("rechecks recipient ownership for repeat downloads while reusing verified file bytes", async () => {
    seedRecipient();
    const { token } = signCertificateSession(emailHash);
    expect((await download(get("/api/certificates/download", token))).status).toBe(200);
    expect(mocks.reads).toEqual([
      `get:certificate_recipients/${emailHash}`,
      "getAll:certificate_file_chunks/ascent-2026-r1-007_0,certificate_file_chunks/ascent-2026-r1-007_1",
    ]);
    mocks.reads.length = 0;
    expect((await download(get("/api/certificates/download", token))).status).toBe(200);
    expect(mocks.reads).toEqual([`get:certificate_recipients/${emailHash}`]);
  });
});

const round2Doc = {
  edition: "ascent-2026",
  round: 2,
  rank: 12,
  total: 97,
  name: "Round Two Person",
  team: "Team Lambda",
  part: 2,
  outcome: "accepted",
  checks_passed: 19,
  checks_total: 19,
  score: 1031.391,
  standing: "finalist",
};
const round2Summary = {
  rank: 12,
  total: 97,
  team: "Team Lambda",
  part: 2,
  outcome: "accepted",
  checksPassed: 19,
  checksTotal: 19,
  score: 1031.391,
  standing: "finalist",
};
function seedRound2(extra: Record<string, unknown> = {}) {
  mocks.store.set(`round2_results/${emailHash}`, { ...round2Doc, ...extra });
}

describe("Round 2 results", () => {
  it("parses stored results fail-closed", async () => {
    const { parseRound2Result } = await import("../src/lib/certificates/round2");
    expect(parseRound2Result(round2Doc)).toMatchObject({ rank: 12, outcome: "accepted" });
    expect(
      parseRound2Result({ ...round2Doc, checks_passed: null, checks_total: null, outcome: "no_submission", rank: 41, standing: "participant" }),
    ).toMatchObject({ checksPassed: null, checksTotal: null });
    for (const bad of [
      undefined,
      { ...round2Doc, round: 1 },
      { ...round2Doc, edition: "ascent-2025" },
      { ...round2Doc, rank: 0 },
      { ...round2Doc, rank: 98 },
      { ...round2Doc, rank: 1.5 },
      { ...round2Doc, total: "97" },
      { ...round2Doc, name: " " },
      { ...round2Doc, team: "" },
      { ...round2Doc, part: 5 },
      { ...round2Doc, outcome: "no submission" },
      { ...round2Doc, checks_passed: 20 },
      { ...round2Doc, checks_passed: null },
      { ...round2Doc, checks_total: 0, checks_passed: 0 },
      { ...round2Doc, score: Number.NaN },
      { ...round2Doc, score: "1031" },
      { ...round2Doc, standing: "reserve" },
      { ...round2Doc, rank: 31, standing: "finalist" },
    ])
      expect(parseRound2Result(bad as Record<string, unknown> | undefined)).toBeNull();
  });

  it("sends a code to a Round 2-only email, then signs it in with its result", async () => {
    seedRound2({ summary: "SECRET-COACHING-NOTE", circumstance: "SECRET-STAFF-NOTE" });
    const known = await requestCode(post("/api/certificates/code", { email: EMAIL, botToken: "t" }));
    const unknown = await requestCode(post("/api/certificates/code", { email: "stranger@example.test", botToken: "t" }));
    expect(known.status).toBe(202);
    expect(await known.json()).toEqual(await unknown.json());
    await flush();
    expect(mocks.send).toHaveBeenCalledOnce();
    const [, payload] = mocks.send.mock.calls[0];
    expect(payload.to).toBe(EMAIL);
    expect(payload.text).toContain("Hello Round Two Person,");
    const code = payload.subject.match(/(\d{6})$/)[1];

    const verified = await verifyCode(post("/api/certificates/verify", { email: EMAIL, code }));
    expect(verified.status).toBe(200);
    const verifiedText = await verified.text();
    expect(JSON.parse(verifiedText)).toEqual({
      ok: true,
      certificate: null,
      round2Certificate: null,
      round2: { ...round2Summary, name: "Round Two Person" },
    });
    const cookie = verified.cookies.get(CERTIFICATE_COOKIE)!.value;
    // Served from the warm cache primed by verify.
    mocks.reads.length = 0;
    const session = await me(get("/api/certificates/me", cookie));
    expect(session.status).toBe(200);
    const sessionText = await session.text();
    expect(JSON.parse(sessionText)).toEqual(JSON.parse(verifiedText));
    expect(mocks.reads).toEqual([`get:certificate_recipients/${emailHash}`, `get:round2_certificate_recipients/${emailHash}`, `get:certificate_organizers/${emailHash}`]);
    for (const text of [verifiedText, sessionText]) {
      expect(text).not.toContain("SECRET");
      expect(text).not.toContain("summary");
      expect(text).not.toContain("circumstance");
    }
    // No certificate: the preview gets a JSON 404, never a PNG.
    const preview = await download(get("/api/certificates/download?disposition=inline", cookie));
    expect(preview.status).toBe(404);
    expect(preview.headers.get("content-type")).toContain("application/json");
  });

  it("returns both the certificate and the Round 2 result, without repeating the name", async () => {
    seedRecipient();
    seedRound2({ name: "Kushal Kumar Putti" });
    storeCode("123456");
    const verified = await verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }));
    expect(verified.status).toBe(200);
    const body = await verified.json();
    expect(body.certificate.name).toBe("Kushal Kumar Putti");
    expect(body.round2).toEqual(round2Summary);
    mocks.reads.length = 0;
    const session = await me(get("/api/certificates/me", verified.cookies.get(CERTIFICATE_COOKIE)!.value));
    expect(await session.json()).toEqual(body);
    expect(mocks.reads).toEqual([`get:round2_certificate_recipients/${emailHash}`, `get:certificate_organizers/${emailHash}`]);
  });

  it("gives an email with neither record the identical 202, no email and no session", async () => {
    const response = await requestCode(post("/api/certificates/code", { email: EMAIL, botToken: "t" }));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true, message: expect.any(String) });
    await flush();
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.store.has(`certificate_codes/${emailHash}`)).toBe(false);
    // Even a stored code (say, from before a record was removed) opens nothing.
    storeCode("123456");
    const verified = await verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }));
    expect(verified.status).toBe(401);
    expect(verified.headers.get("set-cookie")).toBeNull();
    const { token } = signCertificateSession(emailHash);
    expect((await me(get("/api/certificates/me", token))).status).toBe(401);
  });

  it("treats an invalid Round 2 document as absent", async () => {
    seedRound2({ standing: "reserve" });
    storeCode("123456");
    const verified = await verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }));
    expect(verified.status).toBe(401);
    seedRecipient();
    storeCode("123456");
    const withCertificate = await verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }));
    expect(withCertificate.status).toBe(200);
    expect((await withCertificate.json()).round2).toBeNull();
  });
});

describe("Round 2 certificates", () => {
  function seedRound2Certificate() {
    const doc = { ...recipientDoc, round: 2, rank: 43, tier: "round2", team: "Test Team", file_id: "ascent-2026-r2-043-abcdef123456", chunk_count: 1 };
    mocks.store.set(`round2_certificate_recipients/${emailHash}`, doc);
    mocks.store.set(`certificate_file_chunks/${doc.file_id}_0`, { file_id: doc.file_id, index: 0, data: FILE });
    return doc;
  }
  it("signs in an account with only a Round 2 certificate and permits its download", async () => {
    seedRound2Certificate();
    const requested = await requestCode(post("/api/certificates/code", { email: EMAIL, botToken: "t" }));
    expect(requested.status).toBe(202);
    await flush();
    expect(mocks.send).toHaveBeenCalledOnce();
    const [, payload] = mocks.send.mock.calls[0];
    const code = payload.subject.match(/(\d{6})$/)[1];
    const verified = await verifyCode(post("/api/certificates/verify", { email: EMAIL, code }));
    expect(verified.status).toBe(200);
    const body = await verified.json();
    expect(body).toMatchObject({ ok: true, certificate: null, round2: null, round2Certificate: { tier: "round2", rank: 43 } });
    const cookie = verified.cookies.get(CERTIFICATE_COOKIE)!.value;
    expect(await (await me(get("/api/certificates/me", cookie))).json()).toEqual(body);
    const response = await download(get("/api/certificates/download?cert=round2", cookie));
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(FILE);
    expect((await download(get("/api/certificates/download", cookie))).status).toBe(404);
    expect((await verifyCode(post("/api/certificates/verify", { email: EMAIL, code }))).status).toBe(401);
  });
  it("rejects malformed certificate-only accounts at every authentication step", async () => {
    const doc = seedRound2Certificate();
    mocks.store.set(`round2_certificate_recipients/${emailHash}`, { ...doc, tier: "finalist" });
    expect((await requestCode(post("/api/certificates/code", { email: EMAIL, botToken: "t" }))).status).toBe(202);
    await flush();
    expect(mocks.send).not.toHaveBeenCalled();
    storeCode("123456");
    const verified = await verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }));
    expect(verified.status).toBe(401);
    expect(verified.headers.get("set-cookie")).toBeNull();
    expect((await me(get("/api/certificates/me", signCertificateSession(emailHash).token))).status).toBe(401);
  });
  it("returns both certificates after OTP and serves the selected file with integrity checks", async () => {
    seedRecipient(); seedRound2(); const doc = seedRound2Certificate(); storeCode("123456");
    const verified = await verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }));
    const body = await verified.json();
    expect(body.round2Certificate).toMatchObject({ tier: "round2", rank: 43, issuedOn: "9 December 2026", filename: "Ascent-26-Round-2-Certificate-Kushal-Kumar-Putti.png" });
    const cookie = verified.cookies.get(CERTIFICATE_COOKIE)!.value;
    expect(await (await me(get("/api/certificates/me", cookie))).json()).toEqual(body);
    const response = await download(get("/api/certificates/download?cert=round2", cookie));
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(FILE);
    expect(response.headers.get("content-disposition")).toContain("Round-2");
    (await import("../src/lib/certificates/data")).clearCertificateFileCache();
    mocks.store.set(`certificate_file_chunks/${doc.file_id}_0`, { file_id: doc.file_id, index: 0, data: Buffer.from("corrupt") });
    expect((await download(get("/api/certificates/download?cert=round2", cookie))).status).toBe(500);
  });
  it("requires a session and never falls back to another certificate", async () => {
    seedRecipient();
    expect((await download(get("/api/certificates/download?cert=round2&disposition=inline"))).status).toBe(401);
    const cookie = signCertificateSession(emailHash).token;
    expect((await download(get("/api/certificates/download?cert=round2", cookie))).status).toBe(404);
    expect((await download(get("/api/certificates/download?cert=unknown", cookie))).status).toBe(400);
  });
  it("rejects malformed documents and wrong-tier ranks", async () => {
    const { parseRound2Recipient } = await import("../src/lib/certificates/data");
    const doc = seedRound2Certificate();
    expect(parseRound2Recipient(doc)).not.toBeNull();
    for (const extra of [{ round: 1 }, { tier: "finalist" }, { team: "" }, { file_id: recipientDoc.file_id }, { file_bytes: 5000000 }, { rank: 98 }]) expect(parseRound2Recipient({ ...doc, ...extra })).toBeNull();
  });
});

describe("private finalist card downloads", () => {
  const CARD = Buffer.concat([FILE, Buffer.from("finalist-card")]);
  function seedFinalistCard() {
    const certificate = { ...recipientDoc, round: 2, rank: 7, tier: "finalist", team: "Test Team", file_id: "ascent-2026-r2-007-cert12345678", chunk_count: 1 };
    const card = { ...certificate, asset_type: "finalist_card", file_id: "ascent-2026-card-007-card12345678", file_bytes: CARD.length, file_sha256: createHash("sha256").update(CARD).digest("hex") };
    mocks.store.set(`round2_certificate_recipients/${emailHash}`, certificate);
    mocks.store.set(`finalist_card_recipients/${emailHash}`, card);
    mocks.store.set(`certificate_file_chunks/${certificate.file_id}_0`, { file_id: certificate.file_id, index: 0, data: FILE });
    mocks.store.set(`certificate_file_chunks/${card.file_id}_0`, { file_id: card.file_id, index: 0, data: CARD });
    return { certificate, card };
  }
  it("adds matching metadata after OTP and /me while preserving the original certificate", async () => {
    seedFinalistCard(); storeCode("123456");
    const verified = await verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }));
    expect(verified.status).toBe(200);
    const body = await verified.json();
    expect(body.round2Certificate).toMatchObject({
      filename: "Ascent-26-Finalist-Certificate-Kushal-Kumar-Putti.png",
      finalistCard: { filename: "Ascent-26-Finalist-Card-Kushal-Kumar-Putti.png" },
    });
    const cookie = verified.cookies.get(CERTIFICATE_COOKIE)!.value;
    expect(await (await me(get("/api/certificates/me", cookie))).json()).toEqual(body);
    const cardResponse = await download(get("/api/certificates/download?cert=finalist-card", cookie));
    expect(cardResponse.status).toBe(200);
    expect(cardResponse.headers.get("cache-control")).toBe("private, no-store");
    expect(cardResponse.headers.get("content-disposition")).toContain("Finalist-Card-");
    expect(Buffer.from(await cardResponse.arrayBuffer())).toEqual(CARD);
    expect(Buffer.from(await (await download(get("/api/certificates/download?cert=round2", cookie))).arrayBuffer())).toEqual(FILE);
  });
  it("requires the session owner and never accepts a caller-selected identity", async () => {
    seedFinalistCard();
    expect((await download(get("/api/certificates/download?cert=finalist-card&disposition=inline"))).status).toBe(401);
    const otherCookie = signCertificateSession("f".repeat(64)).token;
    expect((await download(get(`/api/certificates/download?cert=finalist-card&emailHash=${emailHash}&rank=7`, otherCookie))).status).toBe(404);
  });
  it("does not grant card-only accounts login or session eligibility", async () => {
    seedFinalistCard(); mocks.store.delete(`round2_certificate_recipients/${emailHash}`);
    storeCode("123456");
    expect((await verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }))).status).toBe(401);
    expect((await me(get("/api/certificates/me", signCertificateSession(emailHash).token))).status).toBe(401);
  });
  it.each([
    { name: "Someone Else" }, { rank: 8, file_id: "ascent-2026-card-008-card12345678" },
    { team: "Another Team" }, { verification_code: "ZZZZ-ZZZZ" },
    { asset_type: "certificate" }, { tier: "round2" }, { edition: "ascent-2027" },
    { round: 1 }, { file_id: "ascent-2026-r2-007-cert12345678" }, { file_bytes: 5_000_000 },
  ])("hides and denies a mismatched or malformed card %j", async extra => {
    const { card } = seedFinalistCard();
    mocks.store.set(`finalist_card_recipients/${emailHash}`, { ...card, ...extra });
    const cookie = signCertificateSession(emailHash).token;
    const response = await me(get("/api/certificates/me", cookie));
    expect(response.status).toBe(200);
    expect((await response.json()).round2Certificate.finalistCard).toBeUndefined();
    expect((await download(get("/api/certificates/download?cert=finalist-card", cookie))).status).toBe(404);
  });
  it("checks current eligibility even after card metadata and bytes were cached", async () => {
    const { certificate } = seedFinalistCard();
    const cookie = signCertificateSession(emailHash).token;
    await me(get("/api/certificates/me", cookie));
    expect((await download(get("/api/certificates/download?cert=finalist-card", cookie))).status).toBe(200);
    mocks.store.set(`round2_certificate_recipients/${emailHash}`, { ...certificate, name: "Changed identity" });
    expect((await download(get("/api/certificates/download?cert=finalist-card", cookie))).status).toBe(404);
    mocks.store.set(`round2_certificate_recipients/${emailHash}`, certificate);
    mocks.store.delete(`finalist_card_recipients/${emailHash}`);
    expect((await download(get("/api/certificates/download?cert=finalist-card", cookie))).status).toBe(404);
  });
  it("fails closed on missing or corrupt card chunks", async () => {
    const { card } = seedFinalistCard();
    const cookie = signCertificateSession(emailHash).token;
    mocks.store.delete(`certificate_file_chunks/${card.file_id}_0`);
    expect((await download(get("/api/certificates/download?cert=finalist-card", cookie))).status).toBe(500);
    mocks.store.set(`certificate_file_chunks/${card.file_id}_0`, { file_id: card.file_id, index: 0, data: Buffer.from("corrupt") });
    expect((await download(get("/api/certificates/download?cert=finalist-card", cookie))).status).toBe(500);
  });
  it("caches card metadata briefly and shares concurrent reads", async () => {
    seedFinalistCard();
    const { buildRound2CertificateSummary, parseRound2Recipient } = await import("../src/lib/certificates/data");
    const recipient = parseRound2Recipient(mocks.store.get(`round2_certificate_recipients/${emailHash}`))!;
    await Promise.all([buildRound2CertificateSummary(emailHash, recipient), buildRound2CertificateSummary(emailHash, recipient)]);
    const count = () => mocks.reads.filter(read => read === `get:finalist_card_recipients/${emailHash}`).length;
    expect(count()).toBe(1);
    await buildRound2CertificateSummary(emailHash, recipient);
    expect(count()).toBe(1);
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 60_001);
    try { await buildRound2CertificateSummary(emailHash, recipient); expect(count()).toBe(2); }
    finally { clock.mockRestore(); }
  });
  it("returns an OTP session and base /me result while optional metadata stalls, then caches late success", async () => {
    seedFinalistCard(); storeCode("123456");
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const original = mocks.db.collection;
    const spy = vi.spyOn(mocks.db, "collection").mockImplementation(name => {
      const collection = original(name);
      if (name !== "finalist_card_recipients") return collection;
      return { ...collection, doc: (id: string) => {
        const ref = collection.doc(id);
        return { ...ref, get: async () => { await gate; return ref.get(); } };
      } };
    });
    vi.useFakeTimers();
    try {
      const pending = verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }));
      await vi.advanceTimersByTimeAsync(1_001);
      const verified = await pending;
      expect(verified.status).toBe(200);
      const cookie = verified.cookies.get(CERTIFICATE_COOKIE)!.value;
      expect(verifyCertificateSession(cookie)).not.toBeNull();
      expect((await verified.json()).round2Certificate.finalistCard).toBeUndefined();
      const restore = me(get("/api/certificates/me", cookie));
      await vi.advanceTimersByTimeAsync(1_001);
      const restored = await restore;
      expect(restored.status).toBe(200);
      expect((await restored.json()).round2Certificate.finalistCard).toBeUndefined();
      release();
      await vi.runAllTimersAsync();
      const ready = await me(get("/api/certificates/me", cookie));
      expect((await ready.json()).round2Certificate.finalistCard).toBeDefined();
      expect(vi.getTimerCount()).toBe(0);
    } finally { release(); spy.mockRestore(); vi.useRealTimers(); }
  });
  it("handles optional read rejection after the response deadline and allows a later retry", async () => {
    const { certificate } = seedFinalistCard();
    const { buildRound2CertificateSummary, parseRound2Recipient } = await import("../src/lib/certificates/data");
    const recipient = parseRound2Recipient(certificate)!;
    let reject!: (error: Error) => void;
    const gate = new Promise<never>((_, rejectRead) => { reject = rejectRead; });
    const original = mocks.db.collection;
    const spy = vi.spyOn(mocks.db, "collection").mockImplementation(name => {
      const collection = original(name);
      if (name !== "finalist_card_recipients") return collection;
      return { ...collection, doc: (id: string) => ({ ...collection.doc(id), get: () => gate }) };
    });
    vi.useFakeTimers();
    try {
      const pending = buildRound2CertificateSummary(emailHash, recipient);
      await vi.advanceTimersByTimeAsync(1_001);
      expect(await pending).not.toHaveProperty("finalistCard");
      reject(new Error("late optional outage"));
      await vi.runAllTimersAsync();
      spy.mockRestore();
      expect(await buildRound2CertificateSummary(emailHash, recipient)).toHaveProperty("finalistCard");
      expect(vi.getTimerCount()).toBe(0);
    } finally { spy.mockRestore(); vi.useRealTimers(); }
  });
  it("keeps certificate summaries usable when the optional card lookup fails", async () => {
    const { certificate } = seedFinalistCard();
    const { buildRound2CertificateSummary, parseRound2Recipient } = await import("../src/lib/certificates/data");
    const original = mocks.db.collection;
    const spy = vi.spyOn(mocks.db, "collection").mockImplementation(name => {
      if (name === "finalist_card_recipients") throw new Error("unavailable");
      return original(name);
    });
    try {
      expect(await buildRound2CertificateSummary(emailHash, parseRound2Recipient(certificate)!)).toMatchObject({ tier: "finalist", filename: "Ascent-26-Finalist-Certificate-Kushal-Kumar-Putti.png" });
    } finally { spy.mockRestore(); }
  });
});


describe("private organizer certificate previews", () => {
  function organizer() { mocks.store.set(`certificate_organizers/${emailHash}`, { enabled: true, name: "Test Organizer" }); }
  function asset(kind: "certificate" | "finalist_card" = "certificate", rank = 7) {
    const digest = createHash("sha256").update(FILE).digest("hex");
    const id = `ascent-2026-${kind === "certificate" ? "r2" : "card"}-${String(rank).padStart(3, "0")}-${digest.slice(0, 12)}`;
    const doc = { ...recipientDoc, round: 2, rank, tier: "finalist", team: "Test Team", asset_type: kind, preview_active: true, file_id: id, chunk_count: 1 };
    mocks.store.set(`certificate_preview_assets/${id}`, doc);
    mocks.store.set(`certificate_file_chunks/${id}_0`, { file_id: id, index: 0, data: FILE });
    return { id, doc };
  }
  it("issues OTP to an enabled organizer-only identity and returns a real organizer-only session", async () => {
    organizer();
    expect((await requestCode(post("/api/certificates/code", { email: EMAIL, botToken: "test" }))).status).toBe(202);
    await flush(); expect(mocks.send).toHaveBeenCalledTimes(1);
    storeCode("123456");
    const verified = await verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }));
    expect(verified.status).toBe(200);
    const body = await verified.json();
    expect(body).toEqual({ ok: true, organizer: { name: "Test Organizer" }, certificate: null, round2: null, round2Certificate: null });
    const cookie = verified.cookies.get(CERTIFICATE_COOKIE)!.value;
    expect(await (await me(get("/api/certificates/me", cookie))).json()).toEqual(body);
    expect(mocks.reads.some(read => read.includes("certificate_preview_assets"))).toBe(false);
  });
  it.each([{ enabled: false, name: "Test" }, { enabled: true, name: "" }, { enabled: "true", name: "Test" }])("does not grant disabled or invalid organizer records access %j", async data => {
    mocks.store.set(`certificate_organizers/${emailHash}`, data);
    await requestCode(post("/api/certificates/code", { email: EMAIL })); await flush(); expect(mocks.send).not.toHaveBeenCalled();
    storeCode("123456"); expect((await verifyCode(post("/api/certificates/verify", { email: EMAIL, code: "123456" }))).status).toBe(401);
  });
  it("denies unauthenticated and participant preview requests without reading assets", async () => {
    const { id } = asset(); seedRecipient();
    expect((await previewList(get("/api/certificates/preview"))).status).toBe(401);
    const cookie = signCertificateSession(emailHash).token;
    expect((await previewList(get("/api/certificates/preview", cookie))).status).toBe(403);
    expect((await download(get(`/api/certificates/download?preview=${id}`, cookie))).status).toBe(403);
    expect(mocks.reads.some(read => read.includes("certificate_preview_assets"))).toBe(false);
  });
  it("lists only safe metadata in rank/type order and downloads both asset kinds", async () => {
    organizer(); const card = asset("finalist_card", 7); const certificate = asset("certificate", 7); asset("certificate", 3);
    const cookie = signCertificateSession(emailHash).token;
    const response = await previewList(get("/api/certificates/preview", cookie));
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json(); expect(body.assets.map((item: {rank:number;kind:string}) => [item.rank,item.kind])).toEqual([[3,"certificate"],[7,"certificate"],[7,"finalist_card"]]);
    for (const item of body.assets) expect(Object.keys(item).sort()).toEqual(["filename","id","kind","name","rank","team","tier"]);
    for (const item of [card,certificate]) {
      const file = await download(get(`/api/certificates/download?preview=${item.id}`,cookie));
      expect(file.status).toBe(200); expect(file.headers.get("cache-control")).toBe("private, no-store"); expect(Buffer.from(await file.arrayBuffer())).toEqual(FILE);
    }
  });
  it("revokes list/download and organizer-only /me immediately even with cached file bytes", async () => {
    organizer(); const { id } = asset(); const cookie = signCertificateSession(emailHash).token;
    expect((await download(get(`/api/certificates/download?preview=${id}`,cookie))).status).toBe(200);
    mocks.store.set(`certificate_organizers/${emailHash}`, {enabled:false,name:"Test Organizer"});
    expect((await previewList(get("/api/certificates/preview",cookie))).status).toBe(403);
    expect((await download(get(`/api/certificates/download?preview=${id}`,cookie))).status).toBe(403);
    expect((await me(get("/api/certificates/me",cookie))).status).toBe(401);
  });
  it.each([{ preview_active:false }, { file_id:"wrong" }, { asset_type:"other" }, { file_sha256:"f".repeat(64) }, { tier:"round2" }, { name:"" }])("hides malformed or inactive preview descriptors %j",async extra => {
    organizer(); const {id,doc}=asset(); mocks.store.set(`certificate_preview_assets/${id}`,{...doc,...extra}); const cookie=signCertificateSession(emailHash).token;
    expect((await (await previewList(get("/api/certificates/preview",cookie))).json()).assets).toEqual([]);
    expect((await download(get(`/api/certificates/download?preview=${id}`,cookie))).status).toBe(404);
  });
  it("fails closed for corrupt/missing preview bytes and invalid IDs",async()=>{
    organizer();const {id}=asset();const cookie=signCertificateSession(emailHash).token;
    mocks.store.delete(`certificate_file_chunks/${id}_0`); expect((await download(get(`/api/certificates/download?preview=${id}`,cookie))).status).toBe(500);
    mocks.store.set(`certificate_file_chunks/${id}_0`,{file_id:id,index:0,data:Buffer.from("corrupt")});expect((await download(get(`/api/certificates/download?preview=${id}`,cookie))).status).toBe(500);
    expect((await download(get("/api/certificates/download?preview=bad",cookie))).status).toBe(404);
    expect((await download(get(`/api/certificates/download?preview=${id}&cert=round2`,cookie))).status).toBe(400);
  });
  it("keeps participant /me working if organizer lookup fails but denies preview",async()=>{
    seedRecipient(); const cookie=signCertificateSession(emailHash).token; const original=mocks.db.collection;
    const spy=vi.spyOn(mocks.db,"collection").mockImplementation(name=>{if(name==="certificate_organizers")throw new Error("role lookup unavailable");return original(name);});
    try {expect((await me(get("/api/certificates/me",cookie))).status).toBe(200);expect((await previewList(get("/api/certificates/preview",cookie))).status).toBe(503);}
    finally{spy.mockRestore();}
  });
});
