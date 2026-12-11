import { redirect } from "next/navigation";
import { loadDemo, renderDemoPage } from "@/demo/page";

export async function GET() {
  const { state, payload } = await loadDemo();
  // A member reaches routes only after saving their own ranking.
  if (payload.trip.stage === "rank_cities" && !payload.trip.viewerRanked) redirect("/demo/rank");
  return renderDemoPage("routes", state, payload);
}
