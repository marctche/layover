import { NextResponse } from "next/server";
import { createServerDb } from "@/db/server";
import { getPricingProgress } from "@/server/pricing-progress";
import { createPricingStore } from "@/server/pricing-store";
import { createSupabaseStore } from "@/server/supabase-store";
import { failure } from "../../../respond";

// Polled by the loading screen after setup. Members only: the service checks the session and
// membership, and the run is read with the caller's own session.
export async function GET(_request: Request, ctx: RouteContext<"/api/v11/trips/[id]/pricing-progress">) {
  const { id } = await ctx.params;
  try {
    const db = await createServerDb();
    const store = { ...createSupabaseStore(db), ...createPricingStore(db) };
    const view = await getPricingProgress(store, { tripId: id, now: new Date() });
    return NextResponse.json(view, { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    return failure(error, "That trip could not be found.");
  }
}
