import { createServerDb } from "@/db/server";
import { groupAlertsForBell, type BellEntry } from "@/server/price-alerts";
import { countsAgainstLimit, refreshPanel, type RefreshPanel } from "@/server/pricing-refresh";
import { createPricingStore } from "@/server/pricing-store";
import { createSupabaseStore } from "@/server/supabase-store";

export interface PageExtras {
  alerts: BellEntry[];
  panel: RefreshPanel;
}

/**
 * What every trip page adds beside its own data: the viewer's price alerts for the bell, and the
 * refresh panel. Opening a page also counts as trip activity for the scheduled refresh. Read with
 * the viewer's own session, so row-level security decides what they see. Never throws: a failure
 * here must not take the page down.
 */
export async function loadPageExtras(tripId: string, now: Date = new Date()): Promise<PageExtras | null> {
  try {
    const db = await createServerDb();
    const pricing = createPricingStore(db);
    const trips = createSupabaseStore(db);
    const userId = await trips.currentUserId();
    if (!userId) return null;
    const role = await trips.getRole(tripId, userId);
    if (!role) return null;
    const [alerts, priced, manual] = await Promise.all([
      pricing.listMyNotifications(50),
      pricing.lastPricedByTrip([tripId]),
      pricing.latestRunWithReason(tripId, "manual_refresh"),
      pricing.touchTripActivity(tripId).catch(() => undefined),
    ]);
    return {
      alerts: groupAlertsForBell(alerts.filter((a) => a.tripId === tripId)),
      panel: refreshPanel({ isCoordinator: role === "coordinator", lastPricedAt: priced.get(tripId) ?? null, lastManualAt: manual && countsAgainstLimit(manual) ? manual.createdAt : null, now }),
    };
  } catch {
    return null;
  }
}
