import { requireReadyUser } from "@/app/_lib/request";
import { renderPage, urlsFor } from "@/ui/v11/page";

// The v11 mockup setup flow, served as is. It creates the trip through POST /api/trips.
export async function GET() {
  const { displayName } = await requireReadyUser("/trips/new");
  return renderPage("setup", { urls: urlsFor(), live: { viewerName: displayName }, title: "New trip" });
}
