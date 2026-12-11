import { redirect } from "next/navigation";
import { loadDemo, renderDemoPage } from "@/demo/page";

export async function GET() {
  const { state, payload } = await loadDemo();
  // Ranking exists only while the group is ranking, as on a live trip.
  if (payload.trip.stage !== "rank_cities") redirect("/demo");
  return renderDemoPage("rank", state, payload);
}
