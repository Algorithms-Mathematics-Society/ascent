import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Individual standings now use the issued certificates and registered-email login. */
export async function POST() {
  return NextResponse.json({
    error: "Individual results are available in the certificate portal. Sign in with your registered email.",
    url: "/certificate",
  }, { status: 410, headers: {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
  } });
}
