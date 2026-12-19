import { type NextRequest, NextResponse } from "next/server";
import { requestHasSameOrigin } from "@/lib/adminSecurity";
import { FINALS_REQUEST_HEADER } from "@/lib/finalistCheckin";
import { readBoundedJson } from "@/lib/requestBody";

const MAX_REQUEST_BYTES = 4 * 1024;

export function noStoreJson(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Cross-site protection without a token: same origin, a custom header and a
 * JSON body (neither of which a cross-site form can send), on top of the
 * SameSite=Strict cookie.
 */
export function isTrustedFinalsRequest(request: NextRequest): boolean {
  return (
    requestHasSameOrigin(request) &&
    request.headers.get(FINALS_REQUEST_HEADER) === "1" &&
    Boolean(request.headers.get("content-type")?.includes("application/json"))
  );
}

export async function readFinalsBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const body = await readBoundedJson(request, MAX_REQUEST_BYTES);
    return body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * On Vercel only the headers its edge sets itself are trusted, never a value
 * a client could supply to get a fresh rate limit. A missing header falls
 * into one shared bucket.
 */
export function finalsClientIp(request: NextRequest): string {
  const first = (name: string) => request.headers.get(name)?.split(",")[0]?.trim();
  const edge = first("x-vercel-forwarded-for") || first("x-real-ip");
  if (process.env.VERCEL) return edge || "unknown";
  return first("x-forwarded-for") || edge || "unknown";
}
