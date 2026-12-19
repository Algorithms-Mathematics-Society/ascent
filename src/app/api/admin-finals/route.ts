import { type NextRequest } from "next/server";
import { isCheckinId, parseCheckinAdd, parseCheckinPatch } from "@/lib/finalistCheckin";
import {
  addCheckin,
  checkinsUnchanged,
  getFinalistCheckins,
  patchCheckin,
  removeCheckin,
  type CheckinResult,
} from "@/lib/finalistCheckinData";
import { getFinalsActor, type FinalsActor } from "@/lib/finalsAccess";
import { isTrustedFinalsRequest, noStoreJson, readFinalsBody } from "@/lib/finalsRequest";

export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => noStoreJson({ success: false, error }, status);
const actorOf = (request: NextRequest) =>
  getFinalsActor((name) => request.cookies.get(name)?.value);

function unavailable(event: string, error: unknown) {
  console.error(event, { error });
  return fail("Check-in is temporarily unavailable.", 503);
}

async function mutate(
  request: NextRequest,
  run: (body: Record<string, unknown>, actor: FinalsActor) => Promise<Response>,
) {
  if (!isTrustedFinalsRequest(request)) return fail("This request was not accepted.", 403);
  try {
    const actor = await actorOf(request);
    if (!actor) return fail("Your session has ended. Sign in again.", 401);
    const body = await readFinalsBody(request);
    if (!body) return fail("This request could not be read.", 422);
    return await run(body, actor);
  } catch (error) {
    return unavailable("finalist_checkin_save_failed", error);
  }
}

function personResponse(result: CheckinResult) {
  if (result.kind === "not_found") return fail("This person is not on the list.", 404);
  if (result.kind === "refused") return fail(result.error, 409);
  return noStoreJson({ success: true, person: result.person });
}

export async function GET(request: NextRequest) {
  try {
    const actor = await actorOf(request);
    if (!actor) return fail("Your session has ended. Sign in again.", 401);
    const quiet = await checkinsUnchanged(request.nextUrl.searchParams.get("cursor"));
    return noStoreJson({
      success: true,
      ...(quiet ? { unchanged: true } : await getFinalistCheckins()),
      viewer: { email: actor.email, via: actor.via },
      loadedAt: new Date().toISOString(),
    });
  } catch (error) {
    return unavailable("finalist_checkin_read_failed", error);
  }
}

export async function PATCH(request: NextRequest) {
  return mutate(request, async (body, actor) => {
    const parsed = parseCheckinPatch(body);
    return parsed.ok ? personResponse(await patchCheckin(parsed.value, actor)) : fail(parsed.error, 422);
  });
}

export async function POST(request: NextRequest) {
  return mutate(request, async (body, actor) => {
    const parsed = parseCheckinAdd(body);
    return parsed.ok ? personResponse(await addCheckin(parsed.value, actor)) : fail(parsed.error, 422);
  });
}

export async function DELETE(request: NextRequest) {
  return mutate(request, async (body, actor) => {
    if (!isCheckinId(body.id)) return fail("Choose a person from the list.", 422);
    const result = await removeCheckin(body.id, actor);
    return result.kind === "removed" ? noStoreJson({ success: true, id: body.id }) : personResponse(result);
  });
}
