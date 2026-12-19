/**
 * The /admin-finals login: password hashing and the signed session cookie.
 * Node only. Shared by the server and scripts/set-finals-login.ts, so it does
 * no I/O. This is not a Firebase account: a finals session opens the check-in
 * roster and nothing else.
 */
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const FINALS_SESSION_COOKIE = "ascent_finals_session";
export const FINALS_SESSION_MAX_AGE_SECONDS = 18 * 60 * 60;
export const FINALS_GATE_PATH = { collection: "admin_config", doc: "finals_gate" } as const;
export const FINALS_PASSWORD_MIN = 6;
const PASSWORD_MAX = 200;

const VERSION = 1;
const SIGNING_CONTEXT = "ascent-finals-session.";

export type FinalsGate = { email: string; salt: string; hash: string; secret: string };
export type FinalsSession = { email: string; sid: string; exp: number };

export function normalizeLoginEmail(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 320) return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** Phone keyboards add stray spaces, so the ends never count. */
export function normalizePassword(value: unknown): string | null {
  if (typeof value !== "string" || value.length > PASSWORD_MAX * 2) return null;
  const password = value.normalize("NFKC").trim();
  return password && password.length <= PASSWORD_MAX ? password : null;
}

function hashPassword(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      Buffer.from(salt, "hex"),
      32,
      { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

/** A new gate always has a new signing secret, which signs every device out. */
export async function createGate(
  email: string,
  password: string,
): Promise<FinalsGate & { v: number }> {
  const salt = randomBytes(16).toString("hex");
  return {
    v: VERSION,
    email,
    salt,
    hash: (await hashPassword(password, salt)).toString("hex"),
    secret: randomBytes(32).toString("hex"),
  };
}

/** null for a missing or malformed document: the gate is then closed. */
export function parseGate(data: Record<string, unknown> | undefined): FinalsGate | null {
  const hex = (value: unknown, bytes: number): value is string =>
    typeof value === "string" && value.length === bytes * 2 && /^[0-9a-f]+$/.test(value);
  if (!data || data.v !== VERSION) return null;
  const { salt, hash, secret } = data;
  const email = normalizeLoginEmail(data.email);
  return email && email === data.email && hex(salt, 16) && hex(hash, 32) && hex(secret, 32)
    ? { email, salt, hash, secret }
    : null;
}

/** The same work for a wrong email as for a wrong password. */
export async function loginMatches(
  email: string,
  password: string,
  gate: FinalsGate,
): Promise<boolean> {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const passwordOk = timingSafeEqual(
    await hashPassword(password, gate.salt),
    Buffer.from(gate.hash, "hex"),
  );
  const emailOk = timingSafeEqual(digest(email), digest(gate.email));
  return passwordOk && emailOk;
}

function signature(payload: string, gate: FinalsGate): Buffer {
  return createHmac("sha256", Buffer.from(gate.secret, "hex"))
    .update(SIGNING_CONTEXT + payload)
    .digest();
}

export function signSession(gate: FinalsGate, now = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify({
      v: VERSION,
      email: gate.email,
      sid: randomBytes(16).toString("hex"),
      exp: Math.floor(now / 1000) + FINALS_SESSION_MAX_AGE_SECONDS,
    }),
  ).toString("base64url");
  return `${payload}.${signature(payload, gate).toString("base64url")}`;
}

export function verifySession(
  value: string,
  gate: FinalsGate,
  now = Date.now(),
): FinalsSession | null {
  if (value.length > 2048) return null;
  const [payload, mac, ...rest] = value.split(".");
  if (!payload || !mac || rest.length) return null;
  const expected = signature(payload, gate);
  const submitted = Buffer.from(mac, "base64url");
  if (submitted.length !== expected.length || !timingSafeEqual(submitted, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<
      string,
      unknown
    > | null;
    const nowSeconds = Math.floor(now / 1000);
    if (
      !data ||
      data.v !== VERSION ||
      data.email !== gate.email ||
      typeof data.sid !== "string" ||
      !/^[0-9a-f]{32}$/.test(data.sid) ||
      typeof data.exp !== "number" ||
      !Number.isSafeInteger(data.exp) ||
      data.exp <= nowSeconds ||
      data.exp > nowSeconds + FINALS_SESSION_MAX_AGE_SECONDS + 60
    ) {
      return null;
    }
    return { email: gate.email, sid: data.sid, exp: data.exp };
  } catch {
    return null;
  }
}
