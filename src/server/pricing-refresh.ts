// When trips get re-priced: the twice-daily scheduled refresh and the coordinator's manual one.
// The pricing itself is `runTripPricing`; this file only decides which trips, in which order,
// and who may ask. Everything here takes injected stores and a price function, so it is tested
// without a database or a provider.
import { timingSafeEqual } from "node:crypto";
import { requireCoordinator, requireMember, requireUser } from "./access";
import { ServiceError } from "./errors";
import { limitNote, parseRunGaps } from "./pricing-gaps";
import { PRICING_STALE_MS } from "./pricing-progress";
import type { PricingRunRow, PricingStore, RunReason } from "./pricing-store";
import { parseInput, tripScopedInput } from "./schemas";
import type { Store } from "./store";
import type { Caps } from "@/pricing/service/types";

/** A trip counts as active when any member viewed or edited it within this window. */
export const ACTIVE_WINDOW_MS = 6 * 24 * 60 * 60 * 1000;
export const MANUAL_REFRESH_COOLDOWN_MS = 60 * 60 * 1000;
/** The cron route lets the function run 300 s; stop starting new trips well before that. */
export const SCHEDULED_BUDGET_MS = 240_000;

/** Never-priced trips first, then the longest since priced; ties by id so the order is stable. */
export function selectScheduledTrips(input: { activeTripIds: string[]; lastPricedAt: Map<string, string> }): string[] {
  const at = (id: string) => (input.lastPricedAt.has(id) ? Date.parse(input.lastPricedAt.get(id)!) : -Infinity);
  return [...new Set(input.activeTripIds)].sort((a, b) => {
    const x = at(a);
    const y = at(b);
    return x === y ? (a < b ? -1 : a > b ? 1 : 0) : x < y ? -1 : 1;
  });
}

/** Constant-time check of the cron route's bearer secret. No secret configured means nobody gets in. */
export function authorizeCron(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 1 || !header) return false;
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header);
  return got.length === want.length && timingSafeEqual(got, want);
}

type ScheduledStore = Pick<PricingStore, "listTripsActiveSince" | "lastPricedByTrip" | "searchesUsedSince" | "latestPricingRun">;

export interface ScheduledDeps {
  store: ScheduledStore;
  price: (input: { tripId: string; reason: RunReason; requestedBy: string | null }) => Promise<unknown>;
  caps: Caps;
  now: () => Date;
  /** Stop starting trips after this long. */
  deadlineMs: number;
  log?: (message: string) => void;
}

export interface ScheduledResult {
  priced: number;
  failed: number;
  skipped: number;
  stopped: "cap" | "time" | null;
}

const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Prices open, recently used trips, oldest priced first, until the daily search cap or the time budget runs out. */
export async function runScheduledRefresh(deps: ScheduledDeps): Promise<ScheduledResult> {
  const started = deps.now();
  const active = await deps.store.listTripsActiveSince(new Date(started.getTime() - ACTIVE_WINDOW_MS));
  const order = selectScheduledTrips({ activeTripIds: active, lastPricedAt: await deps.store.lastPricedByTrip(active) });
  const result: ScheduledResult = { priced: 0, failed: 0, skipped: 0, stopped: null };
  for (const tripId of order) {
    if (deps.now().getTime() - started.getTime() >= deps.deadlineMs) {
      result.stopped = "time";
      break;
    }
    if ((await deps.store.searchesUsedSince(startOfUtcDay(deps.now()))) >= deps.caps.globalDaily) {
      result.stopped = "cap";
      break;
    }
    const last = await deps.store.latestPricingRun(tripId);
    if (last && (last.status === "queued" || last.status === "running") && deps.now().getTime() - Date.parse(last.createdAt) < PRICING_STALE_MS) {
      result.skipped += 1;
      continue;
    }
    try {
      await deps.price({ tripId, reason: "scheduled", requestedBy: null });
      result.priced += 1;
    } catch (error) {
      result.failed += 1;
      deps.log?.(`scheduled pricing for ${tripId} failed: ${error instanceof Error ? error.message.slice(0, 200) : "unknown error"}`);
    }
  }
  return result;
}

/**
 * A manual run counts against the hourly limit unless it failed outright (nothing got priced), so a
 * refresh that dies at start can be retried. The per-trip and daily search caps still bound the cost.
 */
export function countsAgainstLimit(run: Pick<PricingRunRow, "status"> | null): boolean {
  return run !== null && run.status !== "failed";
}

type ManualStore = Store & Pick<PricingStore, "latestRunWithReason" | "latestPricingRun">;

/**
 * The coordinator may refresh once an hour per trip, never while a run is going, and never after
 * approval. Returns the caller's id on success; the route then starts the run. Identity and role
 * come from the session, never from the request body.
 */
export async function authorizeManualRefresh(store: ManualStore, raw: unknown, now: Date): Promise<{ tripId: string; userId: string }> {
  const { tripId } = parseInput(tripScopedInput, raw);
  const userId = await requireUser(store);
  await requireCoordinator(store, tripId, userId);
  const trip = await store.getTrip(tripId);
  if (!trip) throw new ServiceError("not_found");
  if (trip.stage === "approved") throw new ServiceError("conflict", "The trip is approved, so prices are not refreshed.");

  const running = await store.latestPricingRun(tripId);
  if (running && (running.status === "queued" || running.status === "running") && now.getTime() - Date.parse(running.createdAt) < PRICING_STALE_MS) {
    throw new ServiceError("conflict", "Prices are being refreshed now.");
  }
  const last = await store.latestRunWithReason(tripId, "manual_refresh");
  if (last && countsAgainstLimit(last)) {
    const wait = Date.parse(last.createdAt) + MANUAL_REFRESH_COOLDOWN_MS - now.getTime();
    if (wait > 0) {
      const minutes = Math.ceil(wait / 60_000);
      throw new ServiceError("conflict", `Prices were refreshed recently. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`);
    }
  }
  return { tripId, userId };
}

/** The trip's latest pricing run, for members only. The refresh button polls it after starting a run. */
export async function latestRunStatus(
  store: Store & Pick<PricingStore, "latestPricingRun">,
  rawTripId: string,
): Promise<{ run: { id: string; status: PricingRunRow["status"]; limit?: string } | null }> {
  const { tripId } = parseInput(tripScopedInput, { tripId: rawTripId });
  const userId = await requireUser(store);
  await requireMember(store, tripId, userId);
  const run = await store.latestPricingRun(tripId);
  if (!run) return { run: null };
  // A cap that left a failed run with nothing is told apart from a provider failure.
  const limit = run.status === "failed" ? limitNote(parseRunGaps(run)?.capReached ?? null) : null;
  return { run: { id: run.id, status: run.status, ...(limit ? { limit } : {}) } };
}

export interface RefreshPanel {
  /** When prices last landed, or null if they never have. */
  lastPricedAt: string | null;
  /** The coordinator can start a refresh now. */
  canRefresh: boolean;
  /** Set for the coordinator while the hourly limit holds. */
  availableAt: string | null;
  /** A pricing run is going. Nobody is offered a refresh meanwhile, and the page shows the progress. */
  running: boolean;
}

/** What the trip page shows about refreshing. Only the coordinator is ever offered the button. */
export function refreshPanel(input: { isCoordinator: boolean; lastPricedAt: string | null; lastManualAt: string | null; now: Date; running?: boolean }): RefreshPanel {
  const until = input.lastManualAt ? Date.parse(input.lastManualAt) + MANUAL_REFRESH_COOLDOWN_MS : 0;
  const waiting = until > input.now.getTime();
  return {
    lastPricedAt: input.lastPricedAt,
    canRefresh: input.isCoordinator && !waiting && !input.running,
    availableAt: input.isCoordinator && waiting && !input.running ? new Date(until).toISOString() : null,
    running: input.running ?? false,
  };
}
