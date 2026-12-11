// What the loading screen after setup reads: per-city pricing progress for one trip, plus the
// decision to move on to the trip page. Members only. The run row is read with the caller's own
// session (row-level security limits it to their trips) and city names come from the trip itself,
// so nothing from another trip can appear. The page polls this; it never triggers pricing.
import { requireMember, requireUser } from "./access";
import { parseInput, tripScopedInput } from "./schemas";
import type { PricingStore, RunReason, RunStatus } from "./pricing-store";
import type { Services } from "./workspace";

/** How long the loading screen waits before sending the member on, run or not. */
export const PRICING_WAIT_MS = 30_000;

/** A run still unfinished this long after it was created is treated as abandoned. */
export const PRICING_STALE_MS = 15 * 60_000;

export type CityPricingState = "pending" | "priced" | "missing";

export interface PricingProgressView {
  /** waiting: no run row yet. running: queued or running. done: any finished status. */
  state: "waiting" | "running" | "done";
  cities: { id: string; name: string; state: CityPricingState }[];
  /** Destination ids whose prices are still on their way (empty once the run is over). */
  stillPricing: string[];
  /** Flights are the long part of a run and are not tied to one city: pending until the flights run has reported. */
  flights: "pending" | "done";
  proceed: boolean;
  reason: "done" | "timeout" | null;
}

export interface RunSnapshot {
  status: RunStatus | null;
  createdAt: string | null;
  now: Date;
}

const FINISHED: RunStatus[] = ["succeeded", "partial", "failed"];

/** Moves on when the run has finished, or when it has been going for the full wait. */
export function decideProceed(run: RunSnapshot): { proceed: boolean; reason: "done" | "timeout" | null } {
  if (run.status && FINISHED.includes(run.status)) return { proceed: true, reason: "done" };
  if (run.createdAt && run.now.getTime() - Date.parse(run.createdAt) >= PRICING_WAIT_MS) return { proceed: true, reason: "timeout" };
  return { proceed: false, reason: null };
}

type ProgressStore = Services & Pick<PricingStore, "latestPricingRun">;
type Part = unknown;
const bare = (full: string) => full.split(",")[0] ?? full;

export async function getPricingProgress(store: ProgressStore, raw: { tripId: string; now: Date }): Promise<PricingProgressView> {
  const { tripId } = parseInput(tripScopedInput, { tripId: raw.tripId });
  const userId = await requireUser(store);
  await requireMember(store, tripId, userId);

  const [destinations, run] = await Promise.all([store.listDestinations(tripId), store.latestPricingRun(tripId)]);
  const accepted = destinations.filter((d) => d.status !== "suggested");
  const abandoned = run ? !FINISHED.includes(run.status) && raw.now.getTime() - Date.parse(run.createdAt) >= PRICING_STALE_MS : false;
  const finished = run ? FINISHED.includes(run.status) || abandoned : false;
  const byCity = ((run?.progress ?? {}) as { cities?: Record<string, { lodging?: Part; dailySpend?: Part }> }).cities ?? {};

  const cities = accepted.map((d) => {
    const p = byCity[d.id];
    const priced = p?.lodging === "priced" && p?.dailySpend === "priced";
    const state: CityPricingState = priced ? "priced" : finished ? "missing" : "pending";
    return { id: d.id, name: bare(d.name), state };
  });

  const flightCounts = ((run?.progress ?? {}) as { flights?: { priced?: number; missing?: number; notRun?: number } }).flights;
  const flightsReported = (flightCounts?.priced ?? 0) + (flightCounts?.missing ?? 0) + (flightCounts?.notRun ?? 0) > 0;
  const decision = decideProceed({ status: run?.status ?? null, createdAt: run?.createdAt ?? null, now: raw.now });
  return {
    state: !run ? "waiting" : finished ? "done" : "running",
    cities,
    stillPricing: cities.filter((c) => c.state === "pending").map((c) => c.id),
    flights: finished || flightsReported ? "done" : "pending",
    ...decision,
  };
}

/**
 * Starts the first pricing run for a new trip. Called from Next `after()`, so it must never throw:
 * a pricing failure is logged (`reason` defaults to a new trip's first run; the manual refresh passes its own) and the trip stays as created. `price` is `runTripPricing` in production.
 */
export async function startTripPricing(
  input: { tripId: string; userId: string },
  deps: { reason?: RunReason; price: (i: { tripId: string; reason: RunReason; requestedBy: string | null }) => Promise<unknown>; log: (message: string) => void },
): Promise<void> {
  try {
    await deps.price({ tripId: input.tripId, reason: deps.reason ?? "trip_created", requestedBy: input.userId });
  } catch (error) {
    const why = error instanceof Error ? error.message.slice(0, 200) : "unknown error";
    deps.log(`pricing for new trip ${input.tripId} failed: ${why}`);
  }
}
