import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

// The v11 mockup trip page, served as is with the trip's real data.
export async function GET(_request: Request, ctx: RouteContext<"/trips/[id]">) {
  const { id } = await ctx.params;
  const { live } = await loadTripPage(id, `/trips/${encodeURIComponent(id)}`);
  return renderPage("trip", { urls: urlsFor(id), live: { trip: live }, title: live.name, allFlags: true });
}
