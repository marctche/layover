import type { NextRequest } from "next/server";
import { createRequestServices, getLabView, getRoutesView } from "@/server";
import { buildLiveLab, buildLiveRoutes } from "@/ui/v11/live-routes";
import { loadPricingNow, loadRunGaps, stillPricingNames } from "@/ui/v11/still-pricing";
import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

// The v11 private Lab (variant E). ?route=N picks the Nth route on the Routes page. The baseline,
// the suggested asks and every edit are priced by the engine on the stored prices; edits go through
// /api/v11/trips/[id]/lab. Open to every member at every stage, ranked or not.
export async function GET(request: NextRequest, ctx: RouteContext<"/trips/[id]/lab">) {
  const { id } = await ctx.params;
  const raw = request.nextUrl.searchParams.get("route") ?? "";
  const here = `/trips/${encodeURIComponent(id)}/lab?route=${encodeURIComponent(raw)}`;
  const { live } = await loadTripPage(id, here);
  const { store } = await createRequestServices();
  const routes = await getRoutesView(store, { tripId: id });
  const ready = routes.availability.state === "ready" ? routes.availability.routes : [];
  const n = Math.min(Math.max(Number.parseInt(raw, 10) || 1, 1), Math.max(ready.length, 1));
  const picked = ready[n - 1];
  const still = await stillPricingNames(id);
  // When there are no routes to try changes on, the Lab says the same thing the Routes page does.
  const explain = buildLiveRoutes(routes, live, still, await loadRunGaps(id), await loadPricingNow(id));
  const lab = picked
    ? buildLiveLab(await getLabView(store, { tripId: id }, picked.id), live, n, ready.length, still)
    : buildLiveLab(
        { chrome: routes.chrome, state: "unavailable", message: explain.message ?? "Routes are not ready yet.", baseline: null, cities: [], suggestions: [], hasBudget: false, currency: routes.chrome.currency },
        live,
        n,
        0,
        still,
        explain,
      );
  return renderPage("lab", { urls: urlsFor(id), live: { trip: live, lab }, title: live.name, allFlags: true });
}
