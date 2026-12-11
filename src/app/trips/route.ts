import { requireReadyUser } from "@/app/_lib/request";
import { getAppHomeView } from "@/server";
import { renderPage, urlsFor } from "@/ui/v11/page";
import { buildLiveHome } from "@/ui/v11/live";

// The v11 mockup home page, served as is. See src/ui/v11/page.ts.
export async function GET() {
  const { store, displayName } = await requireReadyUser("/trips");
  const { cards } = await getAppHomeView(store);
  return renderPage("home", {
    urls: urlsFor(),
    live: { home: buildLiveHome(cards, displayName) },
    title: "Your trips",
    allFlags: true,
  });
}
