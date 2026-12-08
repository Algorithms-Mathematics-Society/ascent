import { NextRequest, NextResponse } from "next/server";
import { portalResultsForSession } from "@/lib/certificates/data";
import { CERTIFICATE_COOKIE } from "@/lib/certificates/tokens";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

export async function GET(request: NextRequest) {
  try {
    const results = await portalResultsForSession(request.cookies.get(CERTIFICATE_COOKIE)?.value);
    if (!results) {
      const response = reply({ error: "Your session has expired. Request a new code." }, 401);
      if (request.cookies.has(CERTIFICATE_COOKIE)) response.cookies.set(CERTIFICATE_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
      return response;
    }
    return reply({ ok: true, ...(results.organizer ? { organizer: results.organizer } : {}), certificate: results.certificate, round2: results.round2, round2Certificate: results.round2Certificate });
  } catch { return reply({ error: "Could not load your results. Please try again." }, 503); }
}
