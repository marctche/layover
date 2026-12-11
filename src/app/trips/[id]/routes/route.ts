import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

// The v11 mockup routes page, served as is. Its numbers are the mockup's demo data until the
// backend feeds them; only the trip name and the links are real.
export async function GET(_request: Request, ctx: RouteContext<"/trips/[id]/routes">) {
  const { id } = await ctx.params;
  const { live } = await loadTripPage(id, `/trips/${encodeURIComponent(id)}/routes`);
  return renderPage("routes", { urls: urlsFor(id), live: { tripName: live.name }, title: live.name });
}
