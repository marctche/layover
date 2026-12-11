// Assembles the trip-pricing service for production: the secret-key store, the trip loader,
// SerpApi, Claude and the ECB. Entry points (trip creation, the cron route, manual refresh)
// call `runTripPricing`. The loader and the Most Wanted dates are the only logic here and
// are tested; the provider wiring is plain glue and is covered by the real run on one trip.
import airportsJson from "@/data/airports.json";
import { createServiceDb } from "@/db/service";
import { generateRouteOptions } from "@/domain/engine/generate";
import { haversineKm } from "@/domain/planner/geo";
import type { PlannerCity, PlannerFixedEvent, PlannerHome, PlannerInput } from "@/domain/planner/types";
import type { Airport } from "@/domain/airports/search";
import { createDailySpendProvider, type SpendClient } from "@/pricing/daily-spend/claude";
import { createFxProvider, type FxTable } from "@/pricing/fx/ecb";
import { priceTrip } from "@/pricing/service/service";
import type { Caps, PricingDeps, PricingOutcome, PricingTrip, StayDates } from "@/pricing/service/types";
import { searchOnce } from "@/pricing/serpapi/client";
import { buildEngineInput, hashEngineInput, HOME_ID } from "./engine-input";
import { withPriceAlerts } from "./price-alerts";
import { createPricingStore, type CityCostRow, type RunReason } from "./pricing-store";
import { engineResultForHash, loadEngineSnapshot } from "./scenarios";
import { createSupabaseStore } from "./supabase-store";

const AIRPORTS = airportsJson as Airport[];
/** Airports this close to a city count as its airports; the nearest is used when none is. */
const NEAR_KM = 80;
const MAX_CITY_AIRPORTS = 3;

export const DEFAULT_CAPS: Caps = { perTrip: 40, globalDaily: 200 };

export function capsFromEnv(env: Record<string, string | undefined>): Caps {
  const n = (v: string | undefined, d: number) => (v !== undefined && /^\d+$/.test(v) ? Number(v) : d);
  return { perTrip: n(env.PRICING_MAX_SEARCHES_PER_TRIP, DEFAULT_CAPS.perTrip), globalDaily: n(env.PRICING_MAX_SEARCHES_PER_DAY, DEFAULT_CAPS.globalDaily) };
}

function airportsNear(p: { lat: number; lng: number }): string[] {
  const ranked = AIRPORTS.map((a) => ({ a, km: haversineKm(p, a) })).sort((x, y) => x.km - y.km);
  const near = ranked.filter((r) => r.km <= NEAR_KM && r.a.size === "large").slice(0, MAX_CITY_AIRPORTS);
  return (near.length > 0 ? near : ranked.slice(0, 1)).map((r) => r.a.iata);
}

const slug = (text: string) => text.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().toLowerCase().replace(/\s+/g, "-");

type Loader = Parameters<typeof loadEngineSnapshot>[0];

/** Maps a saved trip to the planner's input. Null when it cannot be planned yet (no dates, cities or home airport). */
export async function loadPricingTrip(store: Loader, tripId: string): Promise<PricingTrip | null> {
  const snap = await loadEngineSnapshot(store, tripId);
  const { trip } = snap;
  if (!trip.startDate || !trip.endDate) return null;

  // The first member with a home airport (coordinator first) sets the long-haul searches. One home per
  // trip is what the engine and the quotes table model today; per-member homes need engine support.
  const rank = (m: { role: string }) => (m.role === "coordinator" ? 0 : 1);
  const homeCode = [...snap.members].sort((a, b) => rank(a) - rank(b)).find((m) => m.homeAirport)?.homeAirport ?? snap.constraints?.departureAirport ?? null;
  const homeAirport = AIRPORTS.find((a) => a.iata === homeCode);
  if (!homeAirport) return null;
  const home: PlannerHome = { id: HOME_ID, lat: homeAirport.lat, lng: homeAirport.lng, airports: [homeAirport.iata] };

  const stay = new Map(snap.destinationConstraints.map((d) => [d.destinationId, d]));
  const accepted = snap.destinations.filter((d) => d.status !== "suggested" && d.lat != null && d.lng != null);
  if (accepted.length === 0) return null;
  const cities: PlannerCity[] = accepted.map((d) => {
    const c = stay.get(d.id);
    const city: PlannerCity = { id: d.id, name: d.name, lat: d.lat as number, lng: d.lng as number, airports: airportsNear({ lat: d.lat as number, lng: d.lng as number }), minNights: c?.minNights ?? 1 };
    if (c?.maxNights != null) city.maxNights = c.maxNights;
    return city;
  });
  const ids = new Set(cities.map((c) => c.id));
  const fixedEvents: PlannerFixedEvent[] = snap.fixedEvents
    .filter((e) => e.status !== "suggested" && ids.has(e.destinationId))
    .map((e) => ({ cityId: e.destinationId, startDate: e.startDate, endDate: e.endDate }));
  const planner: PlannerInput = { startDate: trip.startDate, endDate: trip.endDate, home, cities };
  const must = snap.destinationConstraints.filter((d) => d.mustInclude && ids.has(d.destinationId)).map((d) => d.destinationId);
  if (must.length > 0) planner.mustInclude = must;
  if (fixedEvents.length > 0) planner.fixedEvents = fixedEvents;

  const places = Object.fromEntries(
    accepted.map((d) => {
      const cc = d.countryCode ?? "xx";
      return [d.id, { label: `${d.name}, ${cc}`, key: `${cc.toLowerCase()}-${slug(d.name)}` }];
    }),
  );
  return { tripId, currency: trip.baseCurrency, planner, places };
}

/**
 * Stay dates of the Most Wanted route on the flights stored so far. A city with no stored cost yet
 * is given a placeholder only so the engine can still order the stops; the placeholder is never saved.
 */
export async function mostWantedStays(store: Loader, tripId: string, now: Date): Promise<Record<string, StayDates> | null> {
  const snap = await loadEngineSnapshot(store, tripId);
  const placeholder = (destinationId: string, category: CityCostRow["category"]): CityCostRow => ({
    id: `placeholder-${destinationId}-${category}`, destinationId, category, lowMinor: 0, midMinor: 0, highMinor: 0, currency: snap.trip.baseCurrency,
    source: "synthetic", provider: "date-selection-placeholder", scope: "shared", pricedCheckIn: null, pricedCheckOut: null, fxRate: null, fxDate: null,
    fetchedAt: now.toISOString(), expiresAt: null, createdBy: null,
  });
  const have = new Set(snap.cityCosts.map((c) => `${c.destinationId}:${c.category}`));
  const extra = snap.destinations.flatMap((d) => (["lodging", "daily_spend"] as const).filter((c) => !have.has(`${d.id}:${c}`)).map((c) => placeholder(d.id, c)));
  const built = buildEngineInput({ ...snap, cityCosts: [...snap.cityCosts, ...extra] }, now);
  if (!built.ok) return null;
  const result = generateRouteOptions(built.input);
  if (!result.ok) return null;
  const best = result.alternatives.find((a) => a.labels.includes("most_wanted")) ?? result.alternatives[0];
  if (!best) return null;
  return Object.fromEntries(best.route.stops.map((s) => [s.cityId, { checkIn: s.checkIn, checkOut: s.checkOut }]));
}

/**
 * After a pricing run, computes the group's routes and saves them under the input hash, the same
 * record the Routes page reads, so the trip opens with routes ready. Does nothing while a city still
 * lacks lodging or daily spend (routes stay blocked). Never throws: a failure is logged and the run is unaffected.
 */
export async function saveRoutesAfterRun(
  store: Parameters<typeof engineResultForHash>[0] & Loader,
  input: { tripId: string; requestedBy: string | null },
  now: Date,
  log: (message: string) => void = (m) => console.error(m),
): Promise<void> {
  try {
    const built = buildEngineInput(await loadEngineSnapshot(store, input.tripId), now);
    if (!built.ok || built.missingCityCosts.length > 0) return;
    await engineResultForHash(store, { tripId: input.tripId, input: built.input, hash: hashEngineInput(built.input), createdBy: input.requestedBy });
  } catch (error) {
    log(`saving routes after pricing failed for trip ${input.tripId}: ${error instanceof Error ? error.message : "unknown error"}`);
  }
}

/** The Anthropic Messages API over fetch; this is the slice `createDailySpendProvider` needs. */
function anthropicClient(apiKey: string): SpendClient {
  return {
    messages: {
      async create(params, opts) {
        // No key: nothing is sent. Reported as a refused key, which the service does not count.
        if (!apiKey) throw Object.assign(new Error("ANTHROPIC_API_KEY is not set"), { status: 401 });
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
          body: JSON.stringify(params),
          signal: opts?.signal,
        });
        // The status rides on the error so the provider can tell a rejected key from a flaky call.
        if (!res.ok) throw Object.assign(new Error(`Anthropic request failed with status ${res.status}`), { status: res.status });
        return (await res.json()) as Awaited<ReturnType<SpendClient["messages"]["create"]>>;
      },
    },
  };
}

/** Prices one trip with the secret key and the real providers. Server only. */
export async function runTripPricing(input: { tripId: string; reason: RunReason; requestedBy: string | null }, now: () => Date = () => new Date()): Promise<PricingOutcome> {
  const db = createServiceDb();
  const pricing = createPricingStore(db);
  const loader = createSupabaseStore(db);
  const serpKey = process.env.SERPAPI_API_KEY ?? "";
  const fxDays = new Map<string, FxTable>();

  const deps: PricingDeps = {
    store: pricing,
    loadTrip: (tripId) => loadPricingTrip(loader, tripId),
    mostWantedStays: (tripId) => mostWantedStays(loader, tripId, now()),
    search: async (params) => ({ text: await searchOnce(params, { apiKey: serpKey, fetch: (url, init) => fetch(url, init) }), fetchedAt: now().toISOString() }),
    dailySpend: createDailySpendProvider({
      client: anthropicClient(process.env.ANTHROPIC_API_KEY ?? ""),
      cache: {
        async get(city, year) {
          void city;
          void year;
          // The service reads the shared cache itself before asking, so a request here is always a miss.
          return null;
        },
        async put(city, year, e) {
          void city;
          void year;
          void e;
        },
      },
      now,
    }),
    fx: createFxProvider({ fetch: (url) => fetch(url), cache: { get: async (day) => fxDays.get(day) ?? null, put: async (day, t) => void fxDays.set(day, t) }, now }),
    caps: capsFromEnv(process.env),
    now,
  };
  // Alerts compare what each member sees before and after this run; they never affect the run.
  const outcome = await withPriceAlerts(
    { loadSnapshot: () => loadEngineSnapshot(loader, input.tripId), insert: (rows) => pricing.insertPriceNotifications(rows), now, log: (m) => console.error(m) },
    input.tripId,
    () => priceTrip(deps, input),
  );
  if (outcome.status === "succeeded" || outcome.status === "partial") await saveRoutesAfterRun(loader, input, now());
  return outcome;
}
