import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

// The loading screen after setup. It polls /api/v11/trips/[id]/pricing-progress and moves on to
// the trip page when pricing is done or the wait runs out. Members only, like every trip page.
export async function GET(_request: Request, ctx: RouteContext<"/trips/[id]/pricing">) {
  const { id } = await ctx.params;
  const { live } = await loadTripPage(id, `/trips/${encodeURIComponent(id)}/pricing`);
  return renderPage("pricing", { urls: urlsFor(id), live: { tripId: live.tripId, name: live.name }, title: `Pricing ${live.name}` });
}
