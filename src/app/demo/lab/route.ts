import type { NextRequest } from "next/server";
import { loadDemo, renderDemoPage } from "@/demo/page";

// The Lab on the fixture. ?route=N picks the Nth route, as on a live trip.
export async function GET(request: NextRequest) {
  const { state, payload } = await loadDemo();
  const n = Number.parseInt(request.nextUrl.searchParams.get("route") ?? "", 10) || 1;
  return renderDemoPage("lab", state, payload, { routeN: n });
}
