import { createServerDb } from "@/db/server";
import { getPricingProgress } from "@/server/pricing-progress";
import { createPricingStore } from "@/server/pricing-store";
import { createSupabaseStore } from "@/server/supabase-store";
import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

/** Names of the cities whose prices are still on their way. Never blocks the page. */
async function stillPricingNames(tripId: string): Promise<string[]> {
  try {
    const db = await createServerDb();
    const view = await getPricingProgress({ ...createSupabaseStore(db), ...createPricingStore(db) }, { tripId, now: new Date() });
    // "waiting" means no run exists, which is also the case for trips made before pricing existed.
    return view.state === "waiting" ? [] : view.cities.filter((c) => c.state === "pending").map((c) => c.name);
  } catch {
    return [];
  }
}

// The v11 mockup trip page, served as is with the trip's real data.
export async function GET(_request: Request, ctx: RouteContext<"/trips/[id]">) {
  const { id } = await ctx.params;
  const { live } = await loadTripPage(id, `/trips/${encodeURIComponent(id)}`);
  const stillPricing = await stillPricingNames(id);
  return renderPage("trip", { urls: urlsFor(id), live: { trip: live, pricing: { stillPricing } }, title: live.name, allFlags: true });
}
