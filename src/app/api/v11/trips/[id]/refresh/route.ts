import { after, NextResponse } from "next/server";
import { createServerDb } from "@/db/server";
import { authorizeManualRefresh } from "@/server/pricing-refresh";
import { startTripPricing } from "@/server/pricing-progress";
import { createPricingStore } from "@/server/pricing-store";
import { runTripPricing } from "@/server/pricing-run";
import { createSupabaseStore } from "@/server/supabase-store";
import { failure } from "../../../respond";

// Pricing runs in after(), so it shares this function's time limit.
export const maxDuration = 300;

// Coordinator only, once an hour per trip. The trip id comes from the path and is checked against
// the session; the body is not read.
export async function POST(_request: Request, ctx: RouteContext<"/api/v11/trips/[id]/refresh">) {
  const { id } = await ctx.params;
  try {
    const db = await createServerDb();
    const store = { ...createSupabaseStore(db), ...createPricingStore(db) };
    const { tripId, userId } = await authorizeManualRefresh(store, { tripId: id }, new Date());
    after(() => startTripPricing({ tripId, userId }, { reason: "manual_refresh", price: (i) => runTripPricing(i), log: (m) => console.error(m) }));
    return NextResponse.json({ started: true }, { status: 202 });
  } catch (error) {
    return failure(error, "That trip could not be found.");
  }
}
