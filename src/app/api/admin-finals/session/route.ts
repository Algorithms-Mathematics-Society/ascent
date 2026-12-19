import { type NextRequest } from "next/server";
import { readFinalsGate } from "@/lib/finalsAccess";
import {
  FINALS_SESSION_COOKIE,
  FINALS_SESSION_MAX_AGE_SECONDS,
  loginMatches,
  normalizeLoginEmail,
  normalizePassword,
  signSession,
} from "@/lib/finalsGate";
import {
  finalsClientIp,
  isTrustedFinalsRequest,
  noStoreJson,
  readFinalsBody,
} from "@/lib/finalsRequest";
import { adminDb } from "@/lib/firebaseAdmin";
import { consumeSlidingWindows, releaseSlidingWindows, sha256 } from "@/lib/rateLimit";

const WINDOW_MS = 15 * 60 * 1000;
/** Failures only: the whole venue shares one address, so good logins never add up. */
const MAX_FAILURES_PER_IP = 10;
/** Bounds guessing spread over many addresses. Existing sessions are unaffected. */
const MAX_FAILURES_TOTAL = 100;

const fail = (error: string, status: number) => noStoreJson({ success: false, error }, status);

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    maxAge,
  };
}

/** The address comes first: once it is full, it stops using up the shared total. */
function failureWindows(request: NextRequest) {
  const window = { collection: "_rate_limits_finals_gate", windowMs: WINDOW_MS };
  return [
    { ...window, key: sha256(finalsClientIp(request)), maxCount: MAX_FAILURES_PER_IP },
    { ...window, key: "all", maxCount: MAX_FAILURES_TOTAL },
  ];
}

export async function POST(request: NextRequest) {
  if (!isTrustedFinalsRequest(request)) return fail("This request was not accepted.", 403);
  const body = await readFinalsBody(request);
  const email = normalizeLoginEmail(body?.email);
  const password = normalizePassword(body?.password);
  if (!email || !password) return fail("Enter the email and password.", 422);

  try {
    // Always a fresh read, so a changed password works at once everywhere.
    const gate = await readFinalsGate();
    if (!gate) return fail("Check-in is not open yet.", 503);

    const windows = failureWindows(request);
    if ((await consumeSlidingWindows(adminDb, windows)).overLimitIndex !== -1) {
      return fail("Too many failed sign-ins. Try again in 15 minutes.", 429);
    }
    if (!(await loginMatches(email, password, gate))) {
      return fail("That email or password is not right.", 401);
    }
    const release = () => releaseSlidingWindows(adminDb, windows);
    await release().catch(release).catch((error) => {
      console.error("finals_sign_in_release_failed", { error });
    });

    const response = noStoreJson({ success: true });
    response.cookies.set(
      FINALS_SESSION_COOKIE,
      signSession(gate),
      cookieOptions(FINALS_SESSION_MAX_AGE_SECONDS),
    );
    return response;
  } catch (error) {
    // Infrastructure errors only: the submitted password is never logged.
    console.error("finals_sign_in_failed", { error });
    return fail("Sign-in is temporarily unavailable. Try again.", 503);
  }
}

/** Lock this device. */
export async function DELETE(request: NextRequest) {
  if (!isTrustedFinalsRequest(request)) return fail("This request was not accepted.", 403);
  const response = noStoreJson({ success: true });
  response.cookies.set(FINALS_SESSION_COOKIE, "", cookieOptions(0));
  return response;
}
