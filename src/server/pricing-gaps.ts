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
  flightGaps: FlightGap[];
}

type Raw = {
  cities?: Record<string, { lodging?: string; dailySpend?: string }>;
  flights?: { priced?: number; missing?: number; notRun?: number };
  missing?: { id?: string; kind?: string; reason?: string }[];
};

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
    flightGaps: (p.missing ?? []).filter((m) => m.kind === "flights").map((m) => parseFlightGap(m.id ?? "", m.reason ?? "")),
  };
}

/** One line per kind of gap, in plain words. `nameOf` maps a destination id to a city name. */
export function describeRunGaps(gaps: RunGaps, nameOf: (id: string) => string, stillMissing: { dailySpend: string[]; lodging: string[] }): string[] {
  const list = (ids: string[]) => {
    const n = ids.map(nameOf);
    return n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
  };
  const lines: string[] = [];
  if (stillMissing.dailySpend.length) lines.push(`Daily spend could not be estimated for ${list(stillMissing.dailySpend)}.`);
  if (stillMissing.lodging.length) lines.push(`Lodging could not be priced for ${list(stillMissing.lodging)}.`);
  const total = gaps.flightsPriced + gaps.flightsMissing + gaps.flightsNotRun;
  if (gaps.flightsMissing + gaps.flightsNotRun > 0) {
    lines.push(`${gaps.flightsMissing + gaps.flightsNotRun} of ${total} flight searches returned no price.`);
  }
  return lines;
}

/** Plain text for one flight gap, e.g. "Flight in to Stavanger, home from Reykjavík". */
export function flightGapText(g: FlightGap, nameOf: (id: string) => string): string | null {
  if (g.fromId === null || g.toId === null) return null;
  if (g.kind === "round_trip") return `Flight in to ${nameOf(g.fromId)}, home from ${nameOf(g.toId)}`;
  return `Flight ${nameOf(g.fromId)} to ${nameOf(g.toId)}`;
}
