// The trip-pricing service: given a trip and a reason, plan every paid call, skip what the cache
// already holds, stop at the caps, run the providers, and write live quotes and city costs.
// Server only, run with the secret key. Providers and the store are injected.
//
// Rules the code below keeps:
//   - a part that fails (flights, one city's lodging, one city's daily spend) is marked missing and
//     the rest carries on; nothing is ever stored as zero.
//   - this module only inserts machine rows. It has no way to delete or edit a manual row.
//   - every paid call (a SerpApi search or a daily-spend Claude request) counts toward the per-trip cap and the
//     global daily cap; a cached answer is free.
import { createHash } from "node:crypto";
import { planSearches } from "@/domain/planner/plan";
import { money } from "@/domain/money/money";
import { countsAgainstLimit, MANUAL_REFRESH_COOLDOWN_MS } from "@/server/pricing-cooldown";
import { RUN_REFUSED_ERROR, type NewLiveQuote, type RunReason } from "@/server/pricing-store";
import { mapLimit, PROVIDER_CONCURRENCY, serialQueue } from "../concurrency";
import { runPlan } from "../run";
import type { Priced } from "../serpapi";
import { cacheKey, type SearchCache } from "../serpapi/cache";
import type { SearchParams } from "../serpapi/client";
import { isTimeoutReason, KEY_REJECTED, type DailySpendResult } from "../daily-spend/claude";
import { LODGING_CACHE_MS, LODGING_PROVIDER, lodgingRatesProblem, type LodgingEstimate } from "../lodging/claude";
import type { CityProgress, PartState, PricingDeps, PricingOutcome, PricingRequest, PricingTrip, RunProgress } from "./types";

export const FLIGHTS_PROVIDER = "serpapi_google_flights";
export { LODGING_PROVIDER };
export const DAILY_SPEND_PROVIDER = "claude_web_search";
/** A quote stays fresh this long after the provider answered, so one missed refresh still counts as fresh. */
export const QUOTE_TTL_MS = 36 * 3600 * 1000;
/** A cached SerpApi response is reused for this long. */
export const PROVIDER_CACHE_MS = 24 * 3600 * 1000;
/** A saved provider error body is kept this long for diagnosis. */
export const PROVIDER_FAILURE_MS = 24 * 3600 * 1000;
/** A failed provider call is retried once after this wait. */
export const RETRY_BACKOFF_MS = 2000;
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Claude requests one run may make per city when no cap is configured: lodging and daily spend, plus one retry between them. */
export const CLAUDE_CALLS_PER_CITY = 3;
const CLAUDE_CAP_REASON = "Claude call cap reached";
const DAY_MS = 24 * 3600 * 1000;

/** A write that only caches or diagnoses must never lose a paid result: it is logged (code only) and skipped. */
async function bestEffort(deps: PricingDeps, what: string, write: () => Promise<unknown>): Promise<void> {
  try {
    await write();
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    (deps.log ?? console.error)(`pricing: ${what} could not be saved (${typeof code === "string" ? code : error instanceof Error ? error.name : "error"}); continuing with the result in memory`);
  }
}

const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const plus = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

function toLiveQuote(p: Priced, homeId: string, currency: string): NewLiveQuote {
  const base = { amountMinor: p.price.amountMinor, currency, provider: FLIGHTS_PROVIDER, fetchedAt: p.provenance.fetchedAt, expiresAt: plus(p.provenance.fetchedAt, QUOTE_TTL_MS), sourceUrl: p.provenance.url ?? null };
  const end = (id: string) => (id === homeId ? null : id);
  if (p.kind === "one_way") {
    return { ...base, kind: "leg", fromDestinationId: end(p.leg.from), toDestinationId: end(p.leg.to), returnFromDestinationId: null, originAirport: p.originAirport, destinationAirport: p.destinationAirport, durationMinutes: p.leg.durationMinutes, returnMinutes: null };
  }
  return { ...base, kind: "long_haul_fare", fromDestinationId: null, toDestinationId: p.fare.outboundTo, returnFromDestinationId: p.fare.returnFrom, originAirport: p.outboundOriginAirport, destinationAirport: p.returnDestinationAirport, durationMinutes: p.fare.outboundMinutes, returnMinutes: p.fare.returnMinutes };
}

/** Keeps a provider error body (never served as a cache hit). Diagnostics only: a failed write is ignored. */
async function recordProviderFailure(deps: PricingDeps, params: SearchParams, entry: { text: string; fetchedAt: string }): Promise<void> {
  try {
    const safe = Object.fromEntries(Object.entries(params).filter(([k]) => k !== "api_key"));
    const fetchedAt = new Date(entry.fetchedAt);
    await deps.store.putProviderFailure({ cacheKey: cacheKey(params), params: safe, response: entry.text, fetchedAt, expiresAt: new Date(fetchedAt.getTime() + PROVIDER_FAILURE_MS) });
  } catch {
    // diagnostics must never fail a pricing run
  }
}

/** Claude requests (lodging and daily spend). Counted before the request, so the cap is exact while parts run side by side. */
interface ClaudeBudget {
  take(): boolean;
}

/** A refresh asks the providers again; only a trip's first run may reuse the 24 h cache. */
interface Budget {
  /** Promises one paid call, or says none is left. */
  reserve(): boolean;
  /** A promised call was made. */
  spend(): void;
  /** Gives back promised calls that were not made. */
  release(n: number): void;
  /** A call that was counted turned out not to be billed. */
  refund(): void;
}

const readsProviderCache = (reason: RunReason) => reason === "trip_created";

export async function priceTrip(deps: PricingDeps, req: PricingRequest): Promise<PricingOutcome> {
  const now = deps.now ?? (() => new Date());
  const trip = await deps.loadTrip(req.tripId);
  if (!trip) throw new Error(`Trip ${req.tripId} cannot be priced: not found or not plannable`);
  const { store } = deps;

  // The database allows one unfinished run per trip: this throws PricingRunActiveError when another
  // run (a cron run, a second click) holds the slot, before anything is spent.
  const run = await store.createPricingRun({ tripId: req.tripId, reason: req.reason, requestedBy: req.requestedBy });

  // Holding the slot, check the limits that the entry points can only check before it: any other
  // manual run is now finished, so the cooldown read here cannot be raced.
  const refusal = await refuseReason(deps, req, run.id, now());
  if (refusal) {
    const progress: RunProgress = { cities: {}, flights: { priced: 0, missing: 0, notRun: 0 }, notRun: [], missing: [] };
    await store.updatePricingRun(run.id, { status: "failed", error: RUN_REFUSED_ERROR, progress, finishedAt: now().toISOString() });
    return { runId: run.id, status: "failed", searchesUsed: 0, progress };
  }
  await store.updatePricingRun(run.id, { status: "running", startedAt: now().toISOString() });

  // What other runs have used today. Read at the start and again after every progress save, so
  // runs on different trips see each other's spend as it is recorded. The cap can still be
  // overshot by calls other runs make between two of their saves (a few in-flight searches each).
  let usedElsewhere = 0;
  let used = 0;
  /** Paid calls promised to parts that are running but have not made them yet. Reserving first keeps the caps exact when parts run side by side. */
  let reserved = 0;
  const remaining = () => Math.max(0, Math.min(deps.caps.perTrip - used - reserved, deps.caps.globalDaily - usedElsewhere - used - reserved));
  /** Notes which cap is out. The daily one outranks the trip's own, since a refresh cannot help until it resets. */
  const noteCap = () => {
    if (deps.caps.globalDaily - usedElsewhere - used - reserved < 1) progress.capReached = "daily";
    else progress.capReached ??= "trip";
  };
  const budget: Budget = {
    reserve: () => {
      if (remaining() < 1) {
        noteCap();
        return false;
      }
      reserved++;
      return true;
    },
    spend: () => {
      reserved--;
      used++;
    },
    release: (n) => {
      reserved -= n;
    },
    refund: () => {
      used--;
    },
  };

  const progress: RunProgress = {
    cities: Object.fromEntries(trip.planner.cities.map((c) => [c.id, { lodging: "pending", dailySpend: "pending", notes: [] } satisfies CityProgress])),
    flights: { priced: 0, missing: 0, notRun: 0 },
    notRun: [],
    missing: [],
  };
  // Parts finish in any order; the writes to the run row go one at a time so an older snapshot never lands after a newer one.
  const enqueue = serialQueue();
  const save = (extra: { status?: "succeeded" | "partial" | "failed"; error?: string; finishedAt?: string } = {}) =>
    enqueue(async () => {
      const saved = used;
      await store.updatePricingRun(run.id, { searchesUsed: saved, progress: structuredClone(progress), ...extra });
      // The day's total now includes this run's saved count; the rest is other runs'.
      try {
        usedElsewhere = Math.max(0, (await store.searchesUsedSince(startOfUtcDay(now()))) - saved);
      } catch {
        // keep the last known figure
      }
    });
  const claudeCap = deps.caps.claudePerRun ?? CLAUDE_CALLS_PER_CITY * trip.planner.cities.length;
  let claudeUsed = 0;
  const claude: ClaudeBudget = {
    take: () => {
      if (claudeUsed >= claudeCap) {
        progress.claudeCapReached = true;
        return false;
      }
      claudeUsed++;
      progress.claudeCalls = claudeUsed;
      return true;
    },
  };
  const readCache = readsProviderCache(req.reason);

  // Pending cities show at once, so a progress poll sees them before any part has answered.
  try {
    usedElsewhere = await store.searchesUsedSince(startOfUtcDay(now()));
    await save();
    // Flights, every city's lodging and every city's daily spend start together: none needs another's result.
    // Daily spend takes its calls from the caps first (one per city, less what the cache holds); lodging is a
    // Claude estimate that holds none, so SerpApi calls go to flights only;
    // flights get the rest, held for the whole flights run so the caps stay exact while the parts overlap.
    // A failed daily-spend call may retry once, so one more call per city is held back for retries.
    const others = await countUncachedCalls(deps, trip);
    const retryRoom = others > 0 ? trip.planner.cities.length : 0;
    const flightsMax = Math.max(0, remaining() - others - retryRoom);
    reserved += flightsMax;
    let settled = false;
    const settleFlights = (paid: number) => {
      if (settled) return;
      settled = true;
      reserved -= flightsMax;
      used += paid;
    };
    const flights = async () => {
      try {
        await priceFlights(deps, trip, progress, flightsMax, settleFlights, now, readCache, noteCap);
      } finally {
        settleFlights(0);
      }
      await save();
    };
    // Daily spend is the slowest part (a Claude request with web search), so its parts are queued first.
    const parts = [
      ...trip.planner.cities.map((city) => async () => {
        const state = progress.cities[city.id] as CityProgress;
        state.dailySpend = await priceDailySpend(deps, trip, city.id, state, budget, claude, now).catch((e) => failedPart(deps, state, "daily spend", e));
        await save();
      }),
      ...trip.planner.cities.map((city) => async () => {
        const state = progress.cities[city.id] as CityProgress;
        state.lodging = await priceLodging(deps, trip, city.id, state, claude, now).catch((e) => failedPart(deps, state, "lodging", e));
        await save();
      }),
    ];
    let failure: { error: unknown } | null = null;
    const guarded = async (part: () => Promise<void>) => {
      try {
        await part();
      } catch (error) {
        failure ??= { error };
      }
    };
    await Promise.all([guarded(flights), mapLimit(parts, PROVIDER_CONCURRENCY, guarded)]);
    if (failure) throw (failure as { error: unknown }).error;
  } catch (err) {
    const error = (err instanceof Error ? err.message : "unexpected error").slice(0, 500);
    // Whatever was spent is on the record, so the cooldown and the daily cap see it.
    await save({ status: "failed", error, finishedAt: now().toISOString() }).catch(() => (deps.log ?? console.error)("pricing: the failed run could not be recorded"));
    return { runId: run.id, status: "failed", searchesUsed: used, progress };
  }

  const parts = Object.values(progress.cities).flatMap((c) => [c.lodging, c.dailySpend]);
  const anyPriced = progress.flights.priced > 0 || parts.includes("priced");
  const allDone = progress.flights.missing === 0 && progress.flights.notRun === 0 && parts.every((p) => p === "priced");
  const status = !anyPriced ? "failed" : allDone ? "succeeded" : "partial";
  await save({ status, finishedAt: now().toISOString() });
  return { runId: run.id, status, searchesUsed: used, progress };
}

/** Why a run must not start, or null. Runs after the run row exists, so concurrent requests see each other. */
async function refuseReason(deps: PricingDeps, req: PricingRequest, runId: string, now: Date): Promise<string | null> {
  const { store } = deps;
  if (req.reason === "manual_refresh") {
    const prev = await store.latestRunWithReason(req.tripId, "manual_refresh", runId);
    if (prev && countsAgainstLimit(prev) && Date.parse(prev.createdAt) + MANUAL_REFRESH_COOLDOWN_MS > now.getTime()) return "cooldown";
  }
  const limit = deps.caps.tripCreationsPerUserDay;
  if (req.reason === "trip_created" && req.requestedBy && limit !== undefined) {
    // Counts this run too, so of two simultaneous creations over the limit both are refused rather than both let through.
    if ((await store.countTripCreationRuns(req.requestedBy, new Date(now.getTime() - DAY_MS))) > limit) return "trip_limit";
  }
  return null;
}

/** A part that threw (a result write failed, say) is marked missing; the other parts and the paid results carry on. */
function failedPart(deps: PricingDeps, state: CityProgress, what: string, error: unknown): PartState {
  const code = (error as { code?: unknown } | null)?.code;
  (deps.log ?? console.error)(`pricing: ${what} failed (${typeof code === "string" ? code : error instanceof Error ? error.name : "error"})`);
  state.notes.push(`${what}: could not be saved`);
  return "missing";
}

/** Paid calls daily spend still needs: one per city, less what the shared cache already holds. Lodging is a Claude estimate and holds no search calls. */
async function countUncachedCalls(deps: PricingDeps, trip: PricingTrip): Promise<number> {
  const year = Number(trip.planner.startDate.slice(0, 4));
  const counts = await Promise.all(
    trip.planner.cities.map(async (city) => {
      const place = trip.places[city.id];
      return place && !(await deps.store.getDailySpend(place.key, year)) ? 1 : (0 as number);
    }),
  );
  return counts.reduce((a, b) => a + b, 0);
}

async function priceFlights(
  deps: PricingDeps,
  trip: PricingTrip,
  progress: RunProgress,
  maxSearches: number,
  /** Called once with the paid calls the run made; the caller turns the held allowance into spent calls. */
  settle: (paid: number) => void,
  now: () => Date,
  readCache: boolean,
  noteCap: () => void,
): Promise<void> {
  const flightMissing = (id: string, reason: string, detail: string) => {
    progress.flights.missing++;
    progress.missing.push({ id, kind: "flights", reason, detail });
  };
  const plan = planSearches(trip.planner);
  if (!plan.ok) {
    flightMissing("plan", "plan_rejected", plan.errors.map((e) => e.message).join("; ").slice(0, 300));
    return;
  }
  const cache: SearchCache = {
    get: async (params) => (readCache ? deps.store.getProviderResponse(cacheKey(params), now()) : null),
    put: (params, entry) =>
      bestEffort(deps, "a flights response", () => deps.store.putProviderResponse(cacheKey(params), entry.text, new Date(entry.fetchedAt), new Date(Date.parse(entry.fetchedAt) + PROVIDER_CACHE_MS))),
  };
  // Counted as calls are made, so a run that throws still reports what it spent.
  let paid = 0;
  try {
    const result = await runPlan(plan.searches, { input: trip.planner, maxSearches, search: deps.search, cache, currency: trip.currency, onProviderError: (params, entry) => recordProviderFailure(deps, params, entry), onPaidCall: (d) => void (paid += d) });
    settle(paid);
    await deps.store.insertLiveQuotes(trip.tripId, result.usable.map((p) => toLiveQuote(p, trip.planner.home.id, trip.currency)));
    progress.flights.priced = result.usable.length;
    progress.flights.notRun = result.notRun.length;
    if (result.notes.length > 0) progress.flightNotes = result.notes;
    if (result.notRun.length > 0) noteCap();
    progress.notRun.push(...result.notRun.map((n) => ({ id: n.id, kind: n.kind, reason: n.reason })));
    for (const m of [...result.missing, ...result.held.map((h) => ({ id: h.id, kind: h.kind, reason: "held" as const, detail: h.flags.map((f) => f.code).join(", ") }))]) {
      flightMissing(m.id, m.reason, m.detail);
    }
  } catch {
    settle(paid);
    flightMissing("flights", "provider_error", "the flights run failed");
  }
}

async function priceLodging(
  deps: PricingDeps,
  trip: PricingTrip,
  cityId: string,
  state: CityProgress,
  claude: ClaudeBudget,
  now: () => Date,
): Promise<PartState> {
  const place = trip.places[cityId];
  if (!place) return "missing";
  const year = Number(trip.planner.startDate.slice(0, 4));
  // Rates swing with the season, so the estimate is for the month the trip starts in.
  const month = Number(trip.planner.startDate.slice(5, 7));
  const key = lodgingCacheKey(place.key, year, month);
  // A city's rate for a month moves slowly, so any run (a refresh too) reuses a saved answer.
  let estimate = await readCachedLodging(deps, key, now(), place.label);
  const fromCache = estimate !== null;
  if (!estimate) {
    // Claude estimate, no SerpApi call: nothing is reserved or counted under the search caps.
    if (!claude.take()) {
      state.notes.push(`lodging: ${CLAUDE_CAP_REASON}`);
      return "not_run";
    }
    let res = await deps.lodging.estimate({ city: place.label, year, month });
    if (res.status !== "ok" && !res.reason.startsWith(KEY_REJECTED) && !isTimeoutReason(res.reason) && claude.take()) {
      await (deps.sleep ?? defaultSleep)(RETRY_BACKOFF_MS);
      res = await deps.lodging.estimate({ city: place.label, year, month });
    }
    if (res.status !== "ok") {
      state.notes.push(`lodging: ${res.reason}`);
      return "missing";
    }
    estimate = res.estimate;
  }
  // The model reports USD; convert to the trip currency with the ECB rate.
  let rates: [number, number, number] = [0, 0, 0];
  let fxRate: number | null = null;
  let fxDate: string | null = null;
  try {
    const usd = [estimate.lowUsd, estimate.typicalUsd, estimate.highUsd].map((x) => money(Math.round(x * 100), "USD"));
    const [l, m, h] = await Promise.all(usd.map((x) => deps.fx.convert(x, trip.currency)));
    rates = [l!.money.amountMinor, m!.money.amountMinor, h!.money.amountMinor];
    fxRate = m!.rate;
    fxDate = m!.rateDate;
  } catch {
    state.notes.push("lodging: currency conversion unavailable");
    return "missing";
  }
  if (rates[0] < 1) {
    state.notes.push("lodging: amount rounds to zero");
    return "missing";
  }
  if (!fromCache) {
    const saved = estimate;
    await bestEffort(deps, "a lodging estimate", () => deps.store.putProviderResponse(key, JSON.stringify(saved), new Date(saved.fetchedAt), new Date(Date.parse(saved.fetchedAt) + LODGING_CACHE_MS)));
  }
  // The row is a room rate for two people, not a priced stay, so it carries no dates and never goes stale on its own.
  await deps.store.insertPricedCityCosts(trip.tripId, [
    { destinationId: cityId, category: "lodging", lowMinor: rates[0], midMinor: rates[1], highMinor: rates[2], currency: trip.currency, source: "estimate", provider: LODGING_PROVIDER, pricedCheckIn: null, pricedCheckOut: null, fxRate, fxDate, expiresAt: null, fetchedAt: estimate.fetchedAt },
  ]);
  state.lodgingBasis = estimate.basis;
  return "priced";
}

// provider_cache keys must be 64 hex characters, so the readable key is hashed.
export const lodgingCacheKey = (cityKey: string, year: number, month: number) =>
  createHash("sha256").update(`claude_lodging:v2:${cityKey}:${year}-${String(month).padStart(2, "0")}`).digest("hex");

async function readCachedLodging(deps: PricingDeps, key: string, now: Date, city: string): Promise<LodgingEstimate | null> {
  const hit = await deps.store.getProviderResponse(key, now);
  if (!hit) return null;
  try {
    const e = JSON.parse(hit.text) as LodgingEstimate;
    return lodgingRatesProblem(e.lowUsd, e.typicalUsd, e.highUsd, city) === null && typeof e.fetchedAt === "string" ? e : null;
  } catch {
    return null;
  }
}

async function priceDailySpend(
  deps: PricingDeps,
  trip: PricingTrip,
  cityId: string,
  state: CityProgress,
  budget: Budget,
  claude: ClaudeBudget,
  now: () => Date,
): Promise<PartState> {
  const place = trip.places[cityId];
  if (!place) return "missing";
  const year = Number(trip.planner.startDate.slice(0, 4));
  const cached = await deps.store.getDailySpend(place.key, year);
  // A call held under the caps and not yet made; given back when the part ends.
  let held = 0;
  if (!cached) {
    if (!budget.reserve()) {
      state.notes.push("search cap reached before this city's daily spend");
      return "not_run";
    }
    held = 1;
  }
  try {
    let amounts: { currency: string; low: number; mid: number; high: number; fetchedAt: string };
    if (cached) {
      amounts = { currency: cached.currency, low: cached.lowMinor, mid: cached.midMinor, high: cached.highMinor, fetchedAt: cached.fetchedAt };
    } else {
      const ask = async (): Promise<DailySpendResult> => {
        if (!claude.take()) return { status: "missing", reason: CLAUDE_CAP_REASON };
        const r = await deps.dailySpend.estimate({ city: place.label, year });
        // A request answered from the provider's own cache cost nothing, so its held call stays held and is given back.
        // A missing or refused key was never billed either.
        const unbilled = r.status === "missing" && r.reason.startsWith(KEY_REJECTED);
        if (!unbilled && (r.status !== "ok" || !r.cached)) {
          budget.spend();
          held--;
        }
        return r;
      };
      let res = await ask();
      // One retry for a failed call (a paid request, so it needs room under the caps). A rejected key
      // is not retried.
      if (res.status !== "ok" && !res.reason.startsWith(KEY_REJECTED) && !isTimeoutReason(res.reason) && res.reason !== CLAUDE_CAP_REASON && budget.reserve()) {
        held++;
        await (deps.sleep ?? defaultSleep)(RETRY_BACKOFF_MS);
        res = await ask();
      }
      if (res.status !== "ok") {
        state.notes.push(`daily spend: ${res.reason}`);
        return "missing";
      }
      const e = res.estimate;
      // The service is the one writer of the shared per-city, per-year cache; the provider's own cache is a no-op.
      if (!res.cached) {
        await bestEffort(deps, "a daily-spend estimate", () => deps.store.putDailySpend({ cityKey: place.key, year, currency: e.currency, lowMinor: e.low, midMinor: e.typical, highMinor: e.high, source: "estimate", provider: DAILY_SPEND_PROVIDER, expiresAt: null, sources: e.sources, model: e.model }));
      }
      amounts = { currency: e.currency, low: e.low, mid: e.typical, high: e.high, fetchedAt: e.fetchedAt };
    }

    let low = amounts.low;
    let mid = amounts.mid;
    let high = amounts.high;
    let fxRate: number | null = null;
    let fxDate: string | null = null;
    if (amounts.currency !== trip.currency) {
      try {
        const [l, m, h] = await Promise.all([amounts.low, amounts.mid, amounts.high].map((x) => deps.fx.convert(money(x, amounts.currency), trip.currency)) as [Promise<Awaited<ReturnType<typeof deps.fx.convert>>>, Promise<Awaited<ReturnType<typeof deps.fx.convert>>>, Promise<Awaited<ReturnType<typeof deps.fx.convert>>>]);
        [low, mid, high] = [l.money.amountMinor, m.money.amountMinor, h.money.amountMinor];
        fxRate = m.rate;
        fxDate = m.rateDate;
      } catch {
        state.notes.push("daily spend: currency conversion unavailable");
        return "missing";
      }
    }
    await deps.store.insertPricedCityCosts(trip.tripId, [
      { destinationId: cityId, category: "daily_spend", lowMinor: low, midMinor: mid, highMinor: high, currency: trip.currency, source: "estimate", provider: DAILY_SPEND_PROVIDER, pricedCheckIn: null, pricedCheckOut: null, fxRate, fxDate, expiresAt: null, fetchedAt: now().toISOString() },
    ]);
    return "priced";
  } finally {
    budget.release(held);
  }
}
