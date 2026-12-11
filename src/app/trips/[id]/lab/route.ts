import type { NextRequest } from "next/server";
import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";

// The v11 mockup private Lab (variant E), served as is. ?route=N picks the route to test.
// Its numbers are the mockup's demo data until the backend feeds them.
export async function GET(request: NextRequest, ctx: RouteContext<"/trips/[id]/lab">) {
  const { id } = await ctx.params;
  const route = request.nextUrl.searchParams.get("route") ?? "";
  const here = `/trips/${encodeURIComponent(id)}/lab?route=${encodeURIComponent(route)}`;
  const { live } = await loadTripPage(id, here);
  return renderPage("lab", { urls: urlsFor(id), live: { tripName: live.name }, title: live.name });
}
