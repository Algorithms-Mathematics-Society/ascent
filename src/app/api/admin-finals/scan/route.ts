import { type NextRequest } from "next/server";
import { scanCheckin } from "@/lib/finalistCheckinData";
import { getFinalsActor } from "@/lib/finalsAccess";
import { isTrustedFinalsRequest, noStoreJson, readFinalsBody } from "@/lib/finalsRequest";
import { verifyTicketCode } from "@/lib/tickets/secret";

export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => noStoreJson({ success: false, error }, status);

/**
 * Checks someone in from a scanned ticket.
 *
 * The signature on the code is checked here and not in the browser: the
 * scanner is a phone held by a volunteer, and a check it could run is a check
 * a forged ticket could talk it out of running.
 */
export async function POST(request: NextRequest) {
  if (!isTrustedFinalsRequest(request)) return fail("This request was not accepted.", 403);
  try {
    const actor = await getFinalsActor((name) => request.cookies.get(name)?.value);
    if (!actor) return fail("Your session has ended. Sign in again.", 401);
    const body = await readFinalsBody(request);
    if (!body) return fail("This request could not be read.", 422);

    const id = await verifyTicketCode(body.code);
    // Deliberately the same message for a malformed code and for a well-formed
    // one that was never issued: telling them apart only helps someone probing.
    if (!id) return fail("This is not an Ascent ticket.", 422);

    const result = await scanCheckin(id, actor);
    if (result.kind === "not_found") return fail("This ticket is not on the list.", 404);
    return noStoreJson({ success: true, person: result.person, applied: result.applied });
  } catch (error) {
    console.error("finalist_checkin_scan_failed", { error });
    return fail("Check-in is temporarily unavailable.", 503);
  }
}
