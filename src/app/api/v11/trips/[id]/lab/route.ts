import { NextResponse } from "next/server";
import { z } from "zod";
import { applyLabAsk, createRequestServices, getTripWorkspaceView } from "@/server";
import { buildLiveTrip } from "@/ui/v11/live";
import { buildLiveLabOutcome } from "@/ui/v11/live-routes";
import { failure, readJson } from "../../../respond";

// One Lab ask from the v11 Lab page: the stops being edited plus a batch of edits. The engine prices
// the result against the route and returns only the caller's own numbers. Nothing is saved.
const city = z.string().min(1).max(64);
const body = z
  .object({
    routeId: z.string().min(1).max(600),
    routeN: z.number().int().min(1).max(10),
    stops: z.array(z.object({ cityId: city, nights: z.number().int().min(1).max(60) }).strict()).min(1).max(8),
    edits: z.array(z.record(z.string(), z.unknown())).min(1).max(8),
  })
  .strict();

export async function POST(request: Request, ctx: RouteContext<"/api/v11/trips/[id]/lab">) {
  const { id } = await ctx.params;
  const parsed = body.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "That change could not be read." }, { status: 400 });
  try {
    const { store } = await createRequestServices();
    const outcome = await applyLabAsk(store, { tripId: id, routeId: parsed.data.routeId, stops: parsed.data.stops, edits: parsed.data.edits });
    const workspace = await getTripWorkspaceView(store, { tripId: id });
    const { live } = buildLiveTrip(workspace, [], "");
    return NextResponse.json(buildLiveLabOutcome(outcome, live, parsed.data.routeN, workspace.trip.baseCurrency));
  } catch (error) {
    return failure(error, "That change could not be read.");
  }
}
