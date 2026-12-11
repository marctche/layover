import { createRequestServices, getRoutesView } from "@/server";
import { buildLiveRoutes } from "@/ui/v11/live-routes";
import { stillPricingNames } from "@/ui/v11/still-pricing";
import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

// The v11 routes page. The routes, their cost split and the viewer's own budget fit come from the
// engine on the stored prices; the page script only places them.
export async function GET(_request: Request, ctx: RouteContext<"/trips/[id]/routes">) {
  const { id } = await ctx.params;
  const { live } = await loadTripPage(id, `/trips/${encodeURIComponent(id)}/routes`);
  const { store } = await createRequestServices();
  const routes = buildLiveRoutes(await getRoutesView(store, { tripId: id }), live, await stillPricingNames(id));
  return renderPage("routes", { urls: urlsFor(id), live: { trip: live, routes }, title: live.name });
}
