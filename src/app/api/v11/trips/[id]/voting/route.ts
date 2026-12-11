import { NextResponse } from "next/server";
import { createRequestServices, reopenVoting } from "@/server";
import { failure } from "../../../respond";

// Turn voting back on for a trip that skipped it. Coordinator only, enforced by the service.
export async function POST(_request: Request, ctx: RouteContext<"/api/v11/trips/[id]/voting">) {
  const { id } = await ctx.params;
  try {
    const { store } = await createRequestServices();
    const { stage } = await reopenVoting(store, { tripId: id });
    return NextResponse.json({ ok: true, stage });
  } catch (error) {
    return failure(error, "Voting could not be turned back on.");
  }
}
