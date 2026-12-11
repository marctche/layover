import { NextResponse } from "next/server";
import { createServiceDb } from "@/db/service";
import { createPricingStore } from "@/server/pricing-store";
import { authorizeCron, runScheduledRefresh, SCHEDULED_BUDGET_MS } from "@/server/pricing-refresh";
import { capsFromEnv, runTripPricing } from "@/server/pricing-run";

// The scheduled refresh. Vercel Cron calls this twice a day with `Authorization: Bearer
// $CRON_SECRET`. It prices several trips in one request, so it takes the full function time.
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!authorizeCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  const result = await runScheduledRefresh({
    store: createPricingStore(createServiceDb()),
    price: (i) => runTripPricing(i),
    caps: capsFromEnv(process.env),
    now: () => new Date(),
    deadlineMs: SCHEDULED_BUDGET_MS,
    log: (m) => console.error(m),
  });
  return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
}
