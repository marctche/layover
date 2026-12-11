// The eu 27 trip (YOW; Paris, Barcelona, Milan, Manchester) from the 2026-12-11 15:10 run, read from
// the local database into tests/fixtures/eu27-quotes.json. The fake provider answers with those saved
// prices; searches that had no saved answer return "no results", and searches in `timeouts` time out.
import quotes from "../../tests/fixtures/eu27-quotes.json";
import { money } from "@/domain/money/money";
import type { PlannerInput } from "@/domain/planner/types";
import type { CityCosts, TripInput } from "@/domain/trip/types";
import { fakeSearch } from "./run.fixtures";
import { SerpApiTimeoutError } from "./serpapi/client";
import type { SearchParams } from "./serpapi/client";
import { buildFlightsOnlyTrip } from "./flights-only-trip";
import type { Priced } from "./serpapi";

export const HOME = "home";
const AIRPORTS: Record<string, string[]> = { paris: ["ORY", "CDG", "BVA"], barcelona: ["BCN", "GRO"], milan: ["LIN", "MXP", "BGY"], manchester: ["MAN", "LPL", "LBA"] };

export const eu27: PlannerInput = {
  startDate: "2027-04-09",
  endDate: "2027-04-23",
  home: { id: HOME, lat: 45.322498, lng: -75.669197, airports: ["YOW"] },
  cities: [
    { id: "paris", name: "Paris", lat: 48.85341, lng: 2.3488, airports: AIRPORTS.paris as string[], minNights: 1 },
    { id: "barcelona", name: "Barcelona", lat: 41.38879, lng: 2.15899, airports: AIRPORTS.barcelona as string[], minNights: 1 },
    { id: "milan", name: "Milan", lat: 45.46427, lng: 9.18951, airports: AIRPORTS.milan as string[], minNights: 1 },
    { id: "manchester", name: "Manchester", lat: 53.48095, lng: -2.23743, airports: AIRPORTS.manchester as string[], minNights: 1 },
  ],
};

interface Saved {
  kind: string;
  from: string | null;
  to: string | null;
  returnFrom: string | null;
  minutes: number;
  returnMinutes: number | null;
  amountMinor: number;
}
const saved = quotes.quotes as Saved[];

const placeOf = (csv: string): string => {
  const first = csv.split(",")[0] as string;
  if (first === "YOW") return HOME;
  const hit = Object.entries(AIRPORTS).find(([, list]) => list.includes(first));
  if (!hit) throw new Error(`unknown airport ${first}`);
  return hit[0];
};

/** What a search is, in city terms: a one-way `from>to`, or an open-jaw `first>last` (fare). */
export function describe(params: SearchParams): { kind: "one_way" | "fare"; from: string; to: string; second: boolean } {
  if (params.type === "2") return { kind: "one_way", from: placeOf(params.departure_id as string), to: placeOf(params.arrival_id as string), second: false };
  const legs = JSON.parse(params.multi_city_json as string) as { departure_id: string; arrival_id: string }[];
  return { kind: "fare", from: placeOf((legs[0] as (typeof legs)[number]).arrival_id), to: placeOf((legs[1] as (typeof legs)[number]).departure_id), second: Boolean(params.departure_token) };
}

function savedFor(d: ReturnType<typeof describe>): Saved | undefined {
  if (d.kind === "fare") return saved.find((q) => q.kind === "long_haul_fare" && q.to === d.from && q.returnFrom === d.to);
  return saved.find((q) => q.kind === "leg" && (q.from ?? HOME) === d.from && (q.to ?? HOME) === d.to);
}

const NO_RESULTS = JSON.stringify({ error: "Google Flights hasn't returned any results for this query." });

/** A provider seeded from the saved answers. `timeouts` decides which searches time out (every try). */
export function eu27Provider(timeouts: (d: ReturnType<typeof describe>) => boolean) {
  const inner = fakeSearch({
    price: (p) => (savedFor(describe(p))?.amountMinor ?? 0) / 100,
    minutes: (p) => {
      const d = describe(p);
      const q = savedFor(d);
      return (d.kind === "fare" && d.second ? q?.returnMinutes : q?.minutes) ?? 120;
    },
    override: (p) => (savedFor(describe(p)) ? undefined : NO_RESULTS),
  });
  const search = async (params: SearchParams) => {
    if (timeouts(describe(params))) {
      inner.calls.push(params);
      throw new SerpApiTimeoutError(15_000);
    }
    return inner.search(params);
  };
  return { calls: inner.calls, search };
}

/** What timed out in the real run: every Manchester search that reached the provider's slow path. */
export const manchesterTimesOut = (d: ReturnType<typeof describe>): boolean =>
  (d.kind === "fare" && (d.from === "manchester" || (d.to === "manchester" && d.from === "paris"))) ||
  (d.kind === "one_way" && ((d.from === HOME && d.to === "manchester") || (d.from === "barcelona" && d.to === "manchester")));

/** The saved prices turned into an engine input: the run's real flights, with lodging and daily spend at their saved mid prices. */
export function eu27Trip(usable: readonly Priced[]): TripInput {
  const trip = buildFlightsOnlyTrip(eu27, usable);
  const mid = (city: string, category: string) => quotes.cityCosts.find((c) => c.city === city && c.category === category);
  const cityCosts: CityCosts[] = eu27.cities.map((c) => ({
    cityId: c.id,
    lodgingPerPersonPerNight: { price: money(mid(c.id, "lodging")?.midMinor ?? 0, "CAD"), source: "live" },
    dailySpendPerPerson: { price: money(mid(c.id, "daily_spend")?.midMinor ?? 0, "CAD"), source: "estimate" },
  }));
  return { ...trip, currency: "CAD", cityCosts };
}
