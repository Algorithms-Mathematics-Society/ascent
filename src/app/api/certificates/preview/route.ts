import { NextRequest, NextResponse } from "next/server";
import { getCertificateOrganizer, listCertificatePreviewAssets } from "@/lib/certificates/data";
import { CERTIFICATE_COOKIE, verifyCertificateSession } from "@/lib/certificates/tokens";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
export async function GET(request: NextRequest) {
  const claims = verifyCertificateSession(request.cookies.get(CERTIFICATE_COOKIE)?.value);
  if (!claims) return reply({ error: "Sign in to continue." }, 401);
  try {
    if (!await getCertificateOrganizer(claims.emailHash)) return reply({ error: "Organizer access required." }, 403);
    return reply({ ok: true, assets: await listCertificatePreviewAssets() });
  } catch { return reply({ error: "Could not load previews. Please try again." }, 503); }
}
