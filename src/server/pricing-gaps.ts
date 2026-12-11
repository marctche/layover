// What the latest pricing run could not price, read for the pages that explain missing prices
// (Routes, Lab, the trip page). Pure parsing; the read is `loadRunGaps` in ui/v11/still-pricing.ts.
import type { PricingRunRow } from "./pricing-store";

export interface FlightGap {
  /** A flight in and home (open jaw) or one leg between two cities. */
  kind: "round_trip" | "leg" | "other";
  /** Destination ids. For a round trip: flies in to `fromId` and home from `toId`. */
  fromId: string | null;
  toId: string | null;
  reason: string;
}

export interface RunGaps {
  status: PricingRunRow["status"];
  /** Cities whose daily spend or lodging the run reported as not priced. */
  dailySpendMissing: string[];
  lodgingMissing: string[];
  flightsPriced: number;
  flightsMissing: number;
  flightsNotRun: number;
  /** Flight searches in `flightsMissing` that missed because the provider timed out, not because it found nothing. */
  flightsTimedOut: number;
  /** Cities with a part the run never started because a cap was reached. */
  notRunCities: number;
  /** Subsets of the missing lists whose last call timed out. */
  dailySpendTimedOut: string[];
  lodgingTimedOut: string[];
  /** Which cap stopped the run, when one did. */
  capReached: "daily" | "trip" | null;
  flightGaps: FlightGap[];
}

type Raw = {
  capReached?: string;
  cities?: Record<string, { lodging?: string; dailySpend?: string; notes?: string[] }>;
  flights?: { priced?: number; missing?: number; notRun?: number };
  missing?: { id?: string; kind?: string; reason?: string; detail?: string }[];
};

const TIMED_OUT = "timed out";

const DAILY_LIMIT = "Daily search limit reached. Prices resume after it resets at midnight UTC.";
const TRIP_LIMIT = "Search limit for this trip reached. Some prices were not looked up.";
const ANY_LIMIT = "Search limit reached. Some prices were not looked up.";

/** The sentence for a run that a cap stopped, or null when none did. */
export function limitNote(cap: "daily" | "trip" | null): string | null {
  return cap === "daily" ? DAILY_LIMIT : cap === "trip" ? TRIP_LIMIT : null;
}

export function parseFlightGap(id: string, reason: string): FlightGap {
  const m = /^(oj|ow):([^>]+)>(.+)$/.exec(id);
  if (!m) return { kind: "other", fromId: null, toId: null, reason };
  return { kind: m[1] === "oj" ? "round_trip" : "leg", fromId: m[2]!, toId: m[3]!, reason };
}

/** Null when there is no run, or it is still going (then nothing is a gap yet). */
export function parseRunGaps(run: Pick<PricingRunRow, "status" | "progress"> | null): RunGaps | null {
  if (!run || run.status === "queued" || run.status === "running") return null;
  const p = (run.progress ?? {}) as Raw;
  const cities = Object.entries(p.cities ?? {});
  return {
    status: run.status,
    dailySpendMissing: cities.filter(([, c]) => c.dailySpend === "missing").map(([id]) => id),
    lodgingMissing: cities.filter(([, c]) => c.lodging === "missing").map(([id]) => id),
    flightsPriced: p.flights?.priced ?? 0,
    flightsMissing: p.flights?.missing ?? 0,
    flightsNotRun: p.flights?.notRun ?? 0,
    flightsTimedOut: (p.missing ?? []).filter((m) => m.kind === "flights" && (m.detail ?? "").startsWith(TIMED_OUT)).length,
    notRunCities: cities.filter(([, c]) => c.lodging === "not_run" || c.dailySpend === "not_run").length,
    dailySpendTimedOut: cities.filter(([, c]) => c.dailySpend === "missing" && (c.notes ?? []).some((n) => n.startsWith(`daily spend: ${TIMED_OUT}`))).map(([id]) => id),
    lodgingTimedOut: cities.filter(([, c]) => c.lodging === "missing" && (c.notes ?? []).some((n) => n.startsWith(`lodging: ${TIMED_OUT}`))).map(([id]) => id),
    capReached: p.capReached === "daily" || p.capReached === "trip" ? p.capReached : null,
    flightGaps: (p.missing ?? []).filter((m) => m.kind === "flights").map((m) => parseFlightGap(m.id ?? "", m.reason ?? "")),
  };
}

/** One line per kind of gap, in plain words. `nameOf` maps a destination id to a city name. */
export function describeRunGaps(gaps: RunGaps, nameOf: (id: string) => string, stillMissing: { dailySpend: string[]; lodging: string[] }): string[] {
  const list = (ids: string[]) => {
    const n = ids.map(nameOf);
    return n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
  };
  const split = (still: string[], timedOut: string[]) => ({ none: still.filter((id) => !timedOut.includes(id)), slow: still.filter((id) => timedOut.includes(id)) });
  const daily = split(stillMissing.dailySpend, gaps.dailySpendTimedOut);
  const lodging = split(stillMissing.lodging, gaps.lodgingTimedOut);
  const lines: string[] = [];
  if (daily.none.length) lines.push(`Daily spend could not be estimated for ${list(daily.none)}.`);
  if (daily.slow.length) lines.push(`Daily spend timed out for ${list(daily.slow)}.`);
  if (lodging.none.length) lines.push(`Lodging could not be priced for ${list(lodging.none)}.`);
  if (lodging.slow.length) lines.push(`Lodging timed out for ${list(lodging.slow)}.`);
  const total = gaps.flightsPriced + gaps.flightsMissing + gaps.flightsNotRun;
  const noPrice = gaps.flightsMissing - gaps.flightsTimedOut;
  if (noPrice > 0) lines.push(`${noPrice} of ${total} flight searches returned no price.`);
  if (gaps.flightsTimedOut > 0) lines.push(`${gaps.flightsTimedOut} flight ${gaps.flightsTimedOut === 1 ? "search" : "searches"} timed out.`);
  // Parts a cap kept from running are not "no price": the provider was never asked.
  if (gaps.flightsNotRun > 0 || gaps.notRunCities > 0) lines.push(limitNote(gaps.capReached) ?? ANY_LIMIT);
  return lines;
}

/** Plain text for one flight gap, e.g. "Flight in to Stavanger, home from Reykjavík". */
export function flightGapText(g: FlightGap, nameOf: (id: string) => string): string | null {
  if (g.fromId === null || g.toId === null) return null;
  if (g.kind === "round_trip") return `Flight in to ${nameOf(g.fromId)}, home from ${nameOf(g.toId)}`;
  return `Flight ${nameOf(g.fromId)} to ${nameOf(g.toId)}`;
}
