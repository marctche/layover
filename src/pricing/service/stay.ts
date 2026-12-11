// Which dates a city's hotel search prices. Hotel prices are a general city price, not a route's:
// the search does not wait for a route and does not change with the order or the night split.
import type { PlannerInput } from "@/domain/planner/types";
import type { StayDates } from "./types";

const DAY_MS = 86_400_000;
/** A representative stay is at least this many nights. */
export const MIN_STAY_NIGHTS = 2;
/** A representative stay is at most this many nights, so a long minimum does not turn a hotel search into a monthly rate. */
export const MAX_STAY_NIGHTS = 5;

const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The stay a city's hotels are priced for, from the trip alone. A city with a fixed event is priced for
 * the event's dates (what a traveler there actually pays). Any other city gets a stay of its minimum nights
 * (between 2 and 5, never longer than the trip), centred in the trip window, where prices are least
 * likely to be an edge-of-trip outlier. Same input, same dates, so the cached search is reused.
 */
export function representativeStay(planner: PlannerInput, cityId: string): StayDates {
  const start = toMs(planner.startDate);
  const end = toMs(planner.endDate);
  const total = Math.max(1, Math.round((end - start) / DAY_MS));
  const event = planner.fixedEvents?.find((e) => e.cityId === cityId);
  if (event) {
    const from = Math.min(Math.max(toMs(event.startDate), start), end);
    const to = Math.min(Math.max(toMs(event.endDate), from + DAY_MS), Math.max(end, from + DAY_MS));
    return { checkIn: toIso(from), checkOut: toIso(to) };
  }
  const minNights = planner.cities.find((c) => c.id === cityId)?.minNights ?? 1;
  const nights = Math.min(total, Math.max(MIN_STAY_NIGHTS, Math.min(minNights, MAX_STAY_NIGHTS)));
  const checkIn = start + Math.floor((total - nights) / 2) * DAY_MS;
  return { checkIn: toIso(checkIn), checkOut: toIso(checkIn + nights * DAY_MS) };
}
