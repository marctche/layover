import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { createRequestServices, getLabView, getRoutesView } from "@/server";
import { buildLiveLab } from "@/ui/v11/live-routes";
import { stillPricingNames } from "@/ui/v11/still-pricing";
import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

// The v11 private Lab (variant E). ?route=N picks the Nth route on the Routes page. The baseline,
// the suggested asks and every edit are priced by the engine on the stored prices; edits go through
// /api/v11/trips/[id]/lab.
export async function GET(request: NextRequest, ctx: RouteContext<"/trips/[id]/lab">) {
  const { id } = await ctx.params;
  const raw = request.nextUrl.searchParams.get("route") ?? "";
  const here = `/trips/${encodeURIComponent(id)}/lab?route=${encodeURIComponent(raw)}`;
  const { view, live } = await loadTripPage(id, here);
  if (view.stage === "rank_cities" && view.viewerRole !== "coordinator" && !view.viewerRanked) redirect(`/trips/${encodeURIComponent(id)}/rank`);
  const { store } = await createRequestServices();
  const routes = await getRoutesView(store, { tripId: id });
  const ready = routes.availability.state === "ready" ? routes.availability.routes : [];
  const n = Math.min(Math.max(Number.parseInt(raw, 10) || 1, 1), Math.max(ready.length, 1));
  const picked = ready[n - 1];
  const lab = picked
    ? buildLiveLab(await getLabView(store, { tripId: id }, picked.id), live, n, ready.length, await stillPricingNames(id))
    : buildLiveLab(
        { chrome: routes.chrome, state: "unavailable", message: "Routes are not ready yet. Open Routes to see what is missing.", baseline: null, cities: [], suggestions: [], hasBudget: false, currency: routes.chrome.currency },
        live,
        n,
        0,
        [],
      );
  return renderPage("lab", { urls: urlsFor(id), live: { trip: live, lab }, title: live.name });
}
