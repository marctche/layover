import { redirect } from "next/navigation";
import { createRequestServices, getRoutesView } from "@/server";
import { needsRankFirst } from "@/ui/v11/live";
import { buildLiveRoutes } from "@/ui/v11/live-routes";
import { loadPricingNow, loadRunGaps, stillPricingNames } from "@/ui/v11/still-pricing";
import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

// The v11 routes page. The routes, their cost split and the viewer's own budget fit come from the
// engine on the stored prices; the page script only places them.
export async function GET(_request: Request, ctx: RouteContext<"/trips/[id]/routes">) {
  const { id } = await ctx.params;
  const { view, live } = await loadTripPage(id, `/trips/${encodeURIComponent(id)}/routes`);
  // While ranking is open, a member reaches Routes only after saving their own ranking (viewerRanked is always
  // true for the coordinator, who never ranks and decides when the group moves on).
  if (needsRankFirst(view)) redirect(`/trips/${encodeURIComponent(id)}/rank`);
  const { store } = await createRequestServices();
  const routes = buildLiveRoutes(await getRoutesView(store, { tripId: id }), live, await stillPricingNames(id), await loadRunGaps(id), await loadPricingNow(id));
  return renderPage("routes", { urls: urlsFor(id), live: { trip: live, routes }, title: live.name, allFlags: true });
}
