// The trip-pricing service: given a trip and a reason, plan every paid call, skip what the cache
// already holds, stop at the caps, run the providers, and write live quotes and city costs.
// Server only, run with the secret key. Providers and the store are injected.
//
// Rules the code below keeps:
//   - a part that fails (flights, one city's lodging, one city's daily spend) is marked missing and
//     the rest carries on; nothing is ever stored as zero.
//   - this module only inserts machine rows. It has no way to delete or edit a manual row.
//   - every paid call (a SerpApi search or a Claude request) counts toward the per-trip cap and the
//     global daily cap; a cached answer is free.
import { planSearches } from "@/domain/planner/plan";
import { money } from "@/domain/money/money";
import type { NewLiveQuote, NewPricedCityCost, RunReason } from "@/server/pricing-store";
import { buildHotelParams, priceCityHotels } from "../hotels/hotels";
import { mapLimit, PROVIDER_CONCURRENCY, serialQueue } from "../concurrency";
import { runPlan } from "../run";
import type { Priced } from "../serpapi";
import { cacheKey, type SearchCache } from "../serpapi/cache";
import { representativeStay } from "./stay";
import { SerpApiTimeoutError, SerpApiUnbilledError, type SearchParams } from "../serpapi/client";
import { isTimeoutReason, KEY_REJECTED } from "../daily-spend/claude";
import type { CityProgress, PartState, PricingDeps, PricingOutcome, PricingRequest, PricingTrip, RunProgress } from "./types";

export const FLIGHTS_PROVIDER = "serpapi_google_flights";
export const HOTELS_PROVIDER = "serpapi_google_hotels";
export const DAILY_SPEND_PROVIDER = "claude_web_search";
/** A quote stays fresh this long after the provider answered, so one missed refresh still counts as fresh. */
export const QUOTE_TTL_MS = 36 * 3600 * 1000;
/** A cached SerpApi response is reused for this long. */
export const PROVIDER_CACHE_MS = 24 * 3600 * 1000;
/** A cached hotel response is reused for this long, on every kind of run: hotel prices move slowly. */
export const HOTEL_CACHE_MS = 7 * 24 * 3600 * 1000;
/** A saved provider error body is kept this long for diagnosis. */
export const PROVIDER_FAILURE_MS = 24 * 3600 * 1000;
/** A failed provider call is retried once after this wait. */
export const RETRY_BACKOFF_MS = 2000;
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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

const hasErrorBody = (text: string): boolean => {
  try {
    return typeof (JSON.parse(text) as { error?: unknown } | null)?.error === "string";
  } catch {
    return false;
  }
};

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

  const run = await store.createPricingRun({ tripId: req.tripId, reason: req.reason, requestedBy: req.requestedBy });
  await store.updatePricingRun(run.id, { status: "running", startedAt: now().toISOString() });

  const usedElsewhere = await store.searchesUsedSince(startOfUtcDay(now()));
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
    enqueue(() => store.updatePricingRun(run.id, { searchesUsed: used, progress: structuredClone(progress), ...extra }));
  const readCache = readsProviderCache(req.reason);

  // Pending cities show at once, so a progress poll sees them before any part has answered.
  await save();
  try {
    // Flights, every city's hotels and every city's daily spend start together: none needs another's result.
    // Hotels and daily spend take their calls from the caps first (one each per city, less what the cache holds);
    // flights get the rest, held for the whole flights run so the caps stay exact while the parts overlap.
    // A failed hotel or daily-spend call may retry once, so one more call per city is held back for retries.
    const others = await countUncachedCalls(deps, trip, now);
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
        state.dailySpend = await priceDailySpend(deps, trip, city.id, state, budget, now);
        await save();
      }),
      ...trip.planner.cities.map((city) => async () => {
        const state = progress.cities[city.id] as CityProgress;
        state.lodging = await priceLodging(deps, trip, city.id, state, budget, now);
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
    await save({ status: "failed", error, finishedAt: now().toISOString() });
    return { runId: run.id, status: "failed", searchesUsed: used, progress };
  }

  const parts = Object.values(progress.cities).flatMap((c) => [c.lodging, c.dailySpend]);
  const anyPriced = progress.flights.priced > 0 || parts.includes("priced");
  const allDone = progress.flights.missing === 0 && progress.flights.notRun === 0 && parts.every((p) => p === "priced");
  const status = !anyPriced ? "failed" : allDone ? "succeeded" : "partial";
  await save({ status, finishedAt: now().toISOString() });
  return { runId: run.id, status, searchesUsed: used, progress };
}

/** Paid calls hotels and daily spend still need: one per city and part, less what their caches already hold. */
async function countUncachedCalls(deps: PricingDeps, trip: PricingTrip, now: () => Date): Promise<number> {
  const counts = await Promise.all(
    trip.planner.cities.map(async (city) => {
      const place = trip.places[city.id];
      if (!place) return 0;
      const stay = representativeStay(trip.planner, city.id);
      const params = buildHotelParams({ cityId: city.id, query: `Hotels in ${place.label}`, checkIn: stay.checkIn, checkOut: stay.checkOut, currency: trip.currency });
      const [hotel, daily] = await Promise.all([deps.store.getProviderResponse(cacheKey(params), now()), deps.store.getDailySpend(place.key, Number(trip.planner.startDate.slice(0, 4)))]);
      return (hotel ? 0 : 1) + (daily ? 0 : 1);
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
    put: async (params, entry) => {
      await deps.store.putProviderResponse(cacheKey(params), entry.text, new Date(entry.fetchedAt), new Date(Date.parse(entry.fetchedAt) + PROVIDER_CACHE_MS));
    },
  };
  try {
    const result = await runPlan(plan.searches, { input: trip.planner, maxSearches, search: deps.search, cache, currency: trip.currency, onProviderError: (params, entry) => recordProviderFailure(deps, params, entry) });
    settle(result.paidCalls);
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
    flightMissing("flights", "provider_error", "the flights run failed");
  }
}

async function priceLodging(
  deps: PricingDeps,
  trip: PricingTrip,
  cityId: string,
  state: CityProgress,
  budget: Budget,
  now: () => Date,
): Promise<PartState> {
  const place = trip.places[cityId];
  if (!place) return "missing";
  const stay = representativeStay(trip.planner, cityId);
  const query = { cityId, query: `Hotels in ${place.label}`, checkIn: stay.checkIn, checkOut: stay.checkOut, currency: trip.currency };
  const params: SearchParams = buildHotelParams(query);
  const key = cacheKey(params);
  // Hotel prices move slowly, so any run (a refresh too) reuses a saved answer.
  const hit = await deps.store.getProviderResponse(key, now());
  // Calls this part holds under the caps and has not yet made; given back when the part ends.
  let held = 0;
  if (!hit) {
    if (!budget.reserve()) {
      state.notes.push("search cap reached before this city's hotels");
      return "not_run";
    }
    held = 1;
  }
  try {
    let fetched: { text: string; fetchedAt: string } | null = hit;
    let rejectedStatus: number | null = null;
    let timedOut: string | null = null;
    const attempt = () =>
      priceCityHotels(query, {
        search: async (p) => {
          if (fetched) return fetched;
          budget.spend();
          held--;
          try {
            fetched = await deps.search(p);
          } catch (err) {
            if (err instanceof SerpApiTimeoutError) timedOut = err.message;
            // Never reached SerpApi, or refused for auth: not billed, so it does not count.
            if (err instanceof SerpApiUnbilledError) budget.refund();
            const m = /HTTP (401|403)\b/.exec(err instanceof Error ? err.message : "");
            if (m) rejectedStatus = Number(m[1]);
            throw err;
          }
          return fetched;
        },
      });
    let result = await attempt();
    // One retry for a failed provider call. It is a paid call, so it needs room under the caps; a
    // rejected key is not retried.
    if (!result.ok && result.reason === "provider_error" && rejectedStatus === null && timedOut === null && !hit && budget.reserve()) {
      held++;
      await (deps.sleep ?? defaultSleep)(RETRY_BACKOFF_MS);
      fetched = null;
      result = await attempt();
    }
    if (!result.ok) {
      if (!hit && fetched && hasErrorBody((fetched as { text: string }).text)) await recordProviderFailure(deps, params, fetched as { text: string; fetchedAt: string });
      state.notes.push(rejectedStatus !== null ? `hotels: ${KEY_REJECTED} (status ${rejectedStatus})` : timedOut !== null ? `hotels: ${timedOut}` : `hotels: ${result.reason}`);
      return "missing";
    }
    if (!hit && fetched) {
      // Only a usable answer is cached, so a provider error is retried next time.
      const entry = fetched as { text: string; fetchedAt: string };
      await deps.store.putProviderResponse(key, entry.text, new Date(entry.fetchedAt), new Date(Date.parse(entry.fetchedAt) + HOTEL_CACHE_MS));
    }
    const t = result.roomPerNight;
    const row: NewPricedCityCost = {
      destinationId: cityId,
      category: "lodging",
      lowMinor: t.budget.amountMinor,
      midMinor: t.mid.amountMinor,
      highMinor: t.comfort.amountMinor,
      currency: trip.currency,
      source: "live",
      provider: HOTELS_PROVIDER,
      pricedCheckIn: result.checkIn,
      pricedCheckOut: result.checkOut,
      fxRate: null,
      fxDate: null,
      expiresAt: plus(result.fetchedAt, HOTEL_CACHE_MS),
      sourceUrl: result.url ?? null,
      fetchedAt: result.fetchedAt,
    };
    await deps.store.insertPricedCityCosts(trip.tripId, [row]);
    if (result.thin) state.lodgingThin = true;
    return "priced";
  } finally {
    budget.release(held);
  }
}

async function priceDailySpend(
  deps: PricingDeps,
  trip: PricingTrip,
  cityId: string,
  state: CityProgress,
  budget: Budget,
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
      const ask = async () => {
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
      if (res.status !== "ok" && !res.reason.startsWith(KEY_REJECTED) && !isTimeoutReason(res.reason) && budget.reserve()) {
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
        await deps.store.putDailySpend({ cityKey: place.key, year, currency: e.currency, lowMinor: e.low, midMinor: e.typical, highMinor: e.high, source: "estimate", provider: DAILY_SPEND_PROVIDER, expiresAt: null, sources: e.sources, model: e.model });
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
