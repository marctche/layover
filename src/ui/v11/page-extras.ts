import { createServerDb } from "@/db/server";
import { groupAlertsForBell, type BellEntry } from "@/server/price-alerts";
import { describeRunGaps, parseRunGaps } from "@/server/pricing-gaps";
import { countsAgainstLimit, refreshPanel, type RefreshPanel } from "@/server/pricing-refresh";
import { PRICING_STALE_MS } from "@/server/pricing-progress";
import { createPricingStore } from "@/server/pricing-store";
import { createSupabaseStore } from "@/server/supabase-store";
import { getTripWorkspaceView } from "@/server";
import { buildInviteCard, type InviteCard } from "./invite-card";

export interface PageExtras {
  /** The invite postcard, for the coordinator only (the one role the invite service lets create invites). Null for everyone else. */
  invite: InviteCard | null;
  alerts: BellEntry[];
  panel: RefreshPanel & {
    /** What the last pricing run left unpriced and nothing has filled since, in plain words. Empty when all is priced. */
    problems: string[];
  };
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
    const [alerts, priced, manual, run, destinations, costs] = await Promise.all([
      pricing.listMyNotifications(50),
      pricing.lastPricedByTrip([tripId]),
      pricing.latestRunWithReason(tripId, "manual_refresh"),
      pricing.latestPricingRun(tripId),
      trips.listDestinations(tripId),
      pricing.listCityCosts(tripId),
      pricing.touchTripActivity(tripId).catch(() => undefined),
    ]);
    const gaps = parseRunGaps(run);
    const running = run !== null && (run.status === "queued" || run.status === "running") && now.getTime() - Date.parse(run.createdAt) < PRICING_STALE_MS;
    const name = new Map(destinations.map((d) => [d.id, d.name.split(",")[0] ?? d.name]));
    const has = (id: string, category: string) => costs.some((c) => c.destinationId === id && c.category === category);
    const problems = gaps
      ? describeRunGaps(gaps, (id) => name.get(id) ?? id, {
          dailySpend: gaps.dailySpendMissing.filter((id) => !has(id, "daily_spend")),
          lodging: gaps.lodgingMissing.filter((id) => !has(id, "lodging")),
        })
      : [];
    const invite = role === "coordinator" ? await getTripWorkspaceView(trips, { tripId }).then(buildInviteCard, () => null) : null;
    return {
      invite,
      alerts: groupAlertsForBell(alerts.filter((a) => a.tripId === tripId)),
      panel: { ...refreshPanel({ isCoordinator: role === "coordinator", lastPricedAt: priced.get(tripId) ?? null, lastManualAt: manual && countsAgainstLimit(manual) ? manual.createdAt : null, now, running }), problems },
    };
  } catch {
    return null;
  }
}
