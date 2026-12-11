import { createRequestServices, getRoutesView } from "@/server";
import { buildLiveRoutes, headlineCost } from "@/ui/v11/live-routes";
import { stillPricingNames } from "@/ui/v11/still-pricing";
import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

/** The viewer's own cost for the Most Wanted route, read the way the Routes page reads it. Null when there is nothing to show. */
async function headline(tripId: string, live: Parameters<typeof buildLiveRoutes>[1], stillPricing: string[]) {
  try {
    const { store } = await createRequestServices();
    return headlineCost(buildLiveRoutes(await getRoutesView(store, { tripId }), live, stillPricing));
  } catch {
    return null;
  }
}

// The v11 mockup trip page, served as is with the trip's real data.
export async function GET(_request: Request, ctx: RouteContext<"/trips/[id]">) {
  const { id } = await ctx.params;
  const { live } = await loadTripPage(id, `/trips/${encodeURIComponent(id)}`);
  const stillPricing = await stillPricingNames(id);
  const cost = await headline(id, live, stillPricing);
  return renderPage("trip", { urls: urlsFor(id), live: { trip: live, pricing: { stillPricing, headline: cost } }, title: live.name, allFlags: true });
}
