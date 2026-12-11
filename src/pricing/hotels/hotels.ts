// Hotel prices from SerpApi Google Hotels, one search per city and date range. The
// search is injected, so tests never touch a network. Tiers come from price (the
// 25th, 50th and 75th percentile of nightly rates), never from star class.
import { z } from "zod";
import { minorUnitDigits, money } from "@/domain/money/money";
import type { Money } from "@/domain/money/money";
import type { SearchParams } from "../serpapi/client";

/** The room the search prices: two adults in one room. The engine turns the room rate into a per-person share for the group. */
export const HOTEL_ADULTS = 2;
/** Fewer nightly rates than this marks the city's lodging as thin. */
export const THIN_BELOW = 5;

export interface HotelQuery {
  cityId: string;
  /** Search text, e.g. "Hotels in Tokyo". */
  query: string;
  checkIn: string;
  checkOut: string;
  currency: string;
}

export interface HotelTiers {
  budget: Money;
  mid: Money;
  comfort: Money;
}

export type HotelResult =
  | {
      ok: true;
      cityId: string;
      /** Nightly rate of one room (two adults) at the 25th, 50th and 75th percentile. The engine splits it by group size. */
      roomPerNight: HotelTiers;
      rateCount: number;
      thin: boolean;
      checkIn: string;
      checkOut: string;
      currency: string;
      /** Google Hotels page for hand spot-checks, when the provider returned one. */
      url?: string;
      fetchedAt: string;
    }
  | { ok: false; cityId: string; reason: "provider_error" | "no_rates" | "bad_response"; detail: string };

export function buildHotelParams(q: HotelQuery): SearchParams {
  return {
    engine: "google_hotels",
    q: q.query,
    check_in_date: q.checkIn,
    check_out_date: q.checkOut,
    adults: String(HOTEL_ADULTS),
    currency: q.currency,
    gl: "ca",
    hl: "en",
  };
}

const envelope = z.looseObject({
  search_metadata: z.looseObject({ google_hotels_url: z.string().optional() }).optional(),
  search_parameters: z.looseObject({ currency: z.string().optional() }).optional(),
  properties: z.array(z.unknown()).optional(),
  error: z.string().optional(),
});
const property = z.looseObject({
  rate_per_night: z.looseObject({ extracted_lowest: z.number().positive() }),
});

/** Linear interpolation between closest ranks; `sorted` is ascending and non-empty. */
export function percentile(sorted: readonly number[], p: number): number {
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return (sorted[lo] as number) + ((sorted[hi] as number) - (sorted[lo] as number)) * (pos - lo);
}

export async function priceCityHotels(
  q: HotelQuery,
  deps: { search(params: SearchParams): Promise<{ text: string; fetchedAt: string }> },
): Promise<HotelResult> {
  const fail = (reason: "provider_error" | "no_rates" | "bad_response", detail: string): HotelResult => ({ ok: false, cityId: q.cityId, reason, detail });
  let entry: { text: string; fetchedAt: string };
  try {
    entry = await deps.search(buildHotelParams(q));
  } catch {
    return fail("provider_error", "search failed");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(entry.text);
  } catch {
    return fail("bad_response", "response was not JSON");
  }
  const parsed = envelope.safeParse(raw);
  if (!parsed.success) return fail("bad_response", "response had an unexpected shape");
  if (parsed.data.error) return fail("provider_error", parsed.data.error);
  const echoed = parsed.data.search_parameters?.currency;
  if (echoed && echoed !== q.currency) return fail("bad_response", `currency ${echoed}, asked ${q.currency}`);

  const rates: number[] = [];
  for (const p of parsed.data.properties ?? []) {
    const r = property.safeParse(p);
    if (r.success) rates.push(r.data.rate_per_night.extracted_lowest);
  }
  if (rates.length === 0) return fail("no_rates", "no property returned a nightly rate");
  rates.sort((a, b) => a - b);

  const digits = 10 ** minorUnitDigits(q.currency);
  const room = (p: number) => money(Math.round(percentile(rates, p) * digits), q.currency);
  const url = parsed.data.search_metadata?.google_hotels_url;
  return {
    ok: true,
    cityId: q.cityId,
    roomPerNight: { budget: room(0.25), mid: room(0.5), comfort: room(0.75) },
    rateCount: rates.length,
    thin: rates.length < THIN_BELOW,
    checkIn: q.checkIn,
    checkOut: q.checkOut,
    currency: q.currency,
    ...(url ? { url } : {}),
    fetchedAt: entry.fetchedAt,
  };
}
