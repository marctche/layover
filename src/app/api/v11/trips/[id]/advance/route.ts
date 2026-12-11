import { NextResponse } from "next/server";
import { advanceTripStage, createRequestServices } from "@/server";
import { failure } from "../../../respond";

// Move the trip to its next stage. Coordinator only, enforced by the service; the group need not
// have finished ranking.
export async function POST(_request: Request, ctx: RouteContext<"/api/v11/trips/[id]/advance">) {
  const { id } = await ctx.params;
  try {
    const { store } = await createRequestServices();
    const { stage } = await advanceTripStage(store, { tripId: id });
    return NextResponse.json({ ok: true, stage });
  } catch (error) {
    return failure(error, "The trip could not move forward.");
  }
}
