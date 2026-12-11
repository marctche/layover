import { redirect } from "next/navigation";
import { createRequestServices, getRoutesView } from "@/server";
import { buildLiveRoutes } from "@/ui/v11/live-routes";
import { stillPricingNames } from "@/ui/v11/still-pricing";
import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

// The v11 routes page. The routes, their cost split and the viewer's own budget fit come from the
// engine on the stored prices; the page script only places them.
export async function GET(_request: Request, ctx: RouteContext<"/trips/[id]/routes">) {
  const { id } = await ctx.params;
  const { view, live } = await loadTripPage(id, `/trips/${encodeURIComponent(id)}/routes`);
  // While ranking is open, a member reaches Routes only after saving their own ranking. The coordinator
  // may look ahead: they decide when the group moves on.
  if (view.stage === "rank_cities" && view.viewerRole !== "coordinator" && !view.viewerRanked) redirect(`/trips/${encodeURIComponent(id)}/rank`);
  const { store } = await createRequestServices();
  const routes = buildLiveRoutes(await getRoutesView(store, { tripId: id }), live, await stillPricingNames(id));
  return renderPage("routes", { urls: urlsFor(id), live: { trip: live, routes }, title: live.name });
}
