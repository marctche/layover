import { createServerDb } from "@/db/server";
import { parseRunGaps, type RunGaps } from "@/server/pricing-gaps";
import { getPricingProgress } from "@/server/pricing-progress";
import { createPricingStore } from "@/server/pricing-store";
import { createSupabaseStore } from "@/server/supabase-store";

/** Names of the cities whose prices are still on their way. Never blocks the page. */
export async function stillPricingNames(tripId: string): Promise<string[]> {
  try {
    const db = await createServerDb();
    const view = await getPricingProgress({ ...createSupabaseStore(db), ...createPricingStore(db) }, { tripId, now: new Date() });
    // "waiting" means no run exists, which is also the case for trips made before pricing existed.
    return view.state === "waiting" ? [] : view.cities.filter((c) => c.state === "pending").map((c) => c.name);
  } catch {
    return [];
  }
}

/** What the latest pricing run could not price. Never throws: it only explains a page, it never blocks one. */
export async function loadRunGaps(tripId: string): Promise<RunGaps | null> {
  try {
    const store = createPricingStore(await createServerDb());
    return parseRunGaps(await store.latestPricingRun(tripId));
  } catch {
    return null;
  }
}
