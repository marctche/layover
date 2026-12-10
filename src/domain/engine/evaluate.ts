import { dateOfNight, nightIndexOf, nightsBetween } from "../dates/dates";
import type { TripInput } from "../trip/types";
import { createPlanContext } from "./plan-context";
import type { LegFlag, RoutePlan } from "./types";
import { validateInput } from "./validate";

/** Legs longer than this get a `long_travel_day` flag. Informational, never a constraint. */
export const LONG_TRAVEL_MINUTES = 8 * 60;

export interface StopSpec {
  cityId: string;
  nights: number;
}

export type EvaluateErrorCode =
  | "invalid_input"
  | "empty_route"
  | "unknown_city"
  | "duplicate_city"
  | "invalid_nights"
  | "below_min_nights"
  | "above_max_nights"
  | "required_city_missing"
  | "order_locked"
  | "event_not_covered"
  | "starts_before_trip"
  | "ends_after_trip"
  | "leg_unavailable"
  | "leg_unpriced"
  | "missing_home_leg";

export interface EvaluateError {
  code: EvaluateErrorCode;
  /** A human sentence, safe to show as is. */
  message: string;
  cityId?: string;
}

export type EvaluateResult = { ok: true; route: RoutePlan } | { ok: false; errors: EvaluateError[] };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2027-04-20" as "Apr 20". */
export function shortDate(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${MONTHS[Number(m) - 1] ?? "?"} ${Number(d)}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Prices and validates a route the caller specified, instead of searching. Dates follow the
 * "fixed events are a window" model:
 *
 * - A city with a fixed event must cover it. The first such stop is the pivot: it keeps the
 *   check-in of the same city in `baseline` when that still covers the event, otherwise the nearest
 *   check-in that does. Stops before it are packed backwards from its arrival, stops after it
 *   forwards from its checkout.
 * - With no fixed-event stop the route ends where `baseline` ended (the trip end if there is none)
 *   and is packed backwards, so cutting or trimming moves the start later. Freed nights are never
 *   handed to another city.
 * - The route must stay inside the trip dates. Anything that does not fit is rejected with the
 *   reason, never silently adjusted.
 *
 * Unquoted legs use the distance estimate and say so in `metrics.estimatedLegs`. Hard constraints
 * (required cities, locked order, start and end city, minimum and maximum nights) are enforced.
 */
export function evaluateRoute(input: TripInput, stops: readonly StopSpec[], baseline?: RoutePlan): EvaluateResult {
  const invalid = validateInput(input);
  if (invalid.length > 0) {
    return { ok: false, errors: [{ code: "invalid_input", message: invalid[0]!.message }] };
  }
  const ctx = createPlanContext(input);
  const { cityById } = ctx;
  const name = (id: string) => cityById.get(id)?.name ?? id;
  const errors: EvaluateError[] = [];
  const fail = (code: EvaluateErrorCode, message: string, cityId?: string) => {
    errors.push(cityId === undefined ? { code, message } : { code, message, cityId });
  };

  if (stops.length === 0) {
    return { ok: false, errors: [{ code: "empty_route", message: "A route needs at least one city." }] };
  }

  const seen = new Set<string>();
  for (const s of stops) {
    const city = cityById.get(s.cityId);
    if (!city) {
      fail("unknown_city", `${s.cityId} is not one of this trip's cities.`, s.cityId);
      continue;
    }
    if (seen.has(s.cityId)) fail("duplicate_city", `${city.name} appears twice.`, s.cityId);
    seen.add(s.cityId);
    if (!Number.isInteger(s.nights) || s.nights < 1) {
      fail("invalid_nights", `${city.name} needs a whole number of nights, at least 1.`, s.cityId);
    } else if (s.nights < city.minNights) {
      fail("below_min_nights", `${city.name} needs at least ${plural(city.minNights, "night")}.`, s.cityId);
    } else if (city.maxNights !== undefined && s.nights > city.maxNights) {
      fail("above_max_nights", `${city.name} allows at most ${plural(city.maxNights, "night")}.`, s.cityId);
    }
  }
  if (errors.length > 0) return { ok: false, errors };

  const order = stops.map((s) => s.cityId);
  const eventsOf = (cityId: string) => input.fixedEvents.filter((e) => e.cityId === cityId);

  // Required cities. `accepted` cities can be dropped: that is the group's choice, not a rule.
  const required = new Set<string>([...(input.mustInclude ?? []), ...input.fixedEvents.map((e) => e.cityId)]);
  for (const id of required) {
    if (!seen.has(id)) {
      const why = eventsOf(id)[0] ? `${eventsOf(id)[0]!.label} is there on ${shortDate(eventsOf(id)[0]!.startDate)}` : "it is a must-visit";
      fail("required_city_missing", `${name(id)} has to stay: ${why}.`, id);
    }
  }
  if (input.startCity !== undefined && order[0] !== input.startCity) {
    fail("order_locked", `${name(input.startCity)} is the fixed starting city.`, input.startCity);
  }
  if (input.endCity !== undefined && order[order.length - 1] !== input.endCity) {
    fail("order_locked", `${name(input.endCity)} is the fixed final city.`, input.endCity);
  }
  const locked = (input.lockedOrder ?? []).filter((id) => seen.has(id));
  if (locked.some((id, i) => i > 0 && order.indexOf(id) < order.indexOf(locked[i - 1]!))) {
    fail("order_locked", `${locked.map(name).join(", ")} have to stay in that order.`);
  }
  if (errors.length > 0) return { ok: false, errors };

  // Dates, as night indexes from the trip start. Night k is the night that begins on day k.
  const tripStart = input.startDate;
  const windowNights = nightsBetween(tripStart, input.endDate);
  const total = stops.reduce((n, s) => n + s.nights, 0);
  const pivotAt = order.findIndex((id) => eventsOf(id).length > 0);
  let start: number;
  let anchorNote: string | null = null;

  if (pivotAt >= 0) {
    const pivot = stops[pivotAt]!;
    const events = eventsOf(pivot.cityId);
    const first = Math.min(...events.map((e) => nightIndexOf(tripStart, e.startDate)));
    const last = Math.max(...events.map((e) => nightIndexOf(tripStart, e.endDate)));
    const lo = last + 1 - pivot.nights;
    if (lo > first) {
      const needed = last - first + 1;
      fail("event_not_covered", `${name(pivot.cityId)} needs at least ${plural(needed, "night")} to cover ${events[0]!.label}.`, pivot.cityId);
      return { ok: false, errors };
    }
    const base = baseline?.stops.find((s) => s.cityId === pivot.cityId);
    const preferred = base ? nightIndexOf(tripStart, base.checkIn) : first;
    const pivotStart = Math.min(Math.max(preferred, lo), first);
    const before = stops.slice(0, pivotAt).reduce((n, s) => n + s.nights, 0);
    start = pivotStart - before;
    anchorNote = `${name(pivot.cityId)} stays on ${shortDate(dateOfNight(tripStart, first))} for ${events[0]!.label}`;
  } else {
    const wanted = baseline ? nightIndexOf(tripStart, baseline.endDate) : windowNights;
    start = Math.min(wanted, windowNights) - total;
  }

  const end = start + total;
  if (start < 0) {
    fail(
      "starts_before_trip",
      `${anchorNote ?? "This route"}${anchorNote ? ", so this would" : " would"} start the trip ${shortDate(dateOfNight(tripStart, start))}, before ${shortDate(tripStart)}.`,
    );
  }
  if (end > windowNights) {
    fail(
      "ends_after_trip",
      `${anchorNote ?? "This route"}${anchorNote ? ", so this would" : " would"} end the trip ${shortDate(dateOfNight(tripStart, end))}, after ${shortDate(input.endDate)}.`,
    );
  }
  if (errors.length > 0) return { ok: false, errors };

  // Every other event stop must still cover its event on the dates this layout gives it.
  let cursor = start;
  stops.forEach((s, i) => {
    if (i !== pivotAt) {
      for (const e of eventsOf(s.cityId)) {
        const first = nightIndexOf(tripStart, e.startDate);
        const last = nightIndexOf(tripStart, e.endDate);
        if (cursor > first || cursor + s.nights < last + 1) {
          fail("event_not_covered", `${name(s.cityId)} would not cover ${e.label} on ${shortDate(e.startDate)}.`, s.cityId);
        }
      }
    }
    cursor += s.nights;
  });
  if (errors.length > 0) return { ok: false, errors };

  for (let i = 1; i < order.length; i++) {
    const from = order[i - 1]!;
    const to = order[i]!;
    const r = ctx.resolveIntercity(from, to);
    if (r === "unavailable") fail("leg_unavailable", `There is no service from ${name(from)} to ${name(to)}.`, to);
    else if (r === "unpriced") fail("leg_unpriced", `No price for ${name(from)} to ${name(to)}, and no coordinates to estimate one.`, to);
  }
  const international = ctx.internationalOptions(order[0]!, order[order.length - 1]!);
  if (!international) fail("missing_home_leg", `No flight is priced between home and ${name(order[0]!)} or ${name(order[order.length - 1]!)}.`);
  if (errors.length > 0 || !international) return { ok: false, errors };

  const route = ctx.buildPlan(
    order,
    stops.map((s) => s.nights),
    start,
    (night) => dateOfNight(tripStart, night),
    international,
  );
  const legFlags: LegFlag[] = route.intercityLegs
    .filter((l) => l.durationMinutes > LONG_TRAVEL_MINUTES)
    .map((l) => ({ from: l.from, to: l.to, flag: "long_travel_day" as const }));
  return { ok: true, route: { ...route, legFlags } };
}
