import { redirect } from "next/navigation";
import { loadTripPage } from "@/ui/v11/trip-page";
import { renderPage, urlsFor } from "@/ui/v11/page";
import { buildLiveRank, rankIsOpen } from "@/ui/v11/live";

// The v11 rank page. Cities, pinned cities and the viewer's saved order are real; the page script
// saves through /api/v11/trips/[id]/rank and the coordinator advances through .../advance.
export async function GET(_request: Request, ctx: RouteContext<"/trips/[id]/rank">) {
  const { id } = await ctx.params;
  const { view, live } = await loadTripPage(id, `/trips/${encodeURIComponent(id)}/rank`);
  // Ranking exists only in the rank stage. A skip-voting trip opens past it, and an approved trip is beyond it.
  if (!rankIsOpen(view.stage)) redirect(`/trips/${encodeURIComponent(id)}`);
  return renderPage("rank", { urls: urlsFor(id), live: { trip: live, rank: buildLiveRank(view, live) }, title: live.name, allFlags: true });
}
