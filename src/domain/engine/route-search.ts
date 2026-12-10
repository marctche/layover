import { dateOfNight, nightIndexOf, nightsBetween } from "../dates/dates";
import type { TripInput } from "../trip/types";
import { allocateWindow, type AllocationEvent } from "./allocate";
import { createPlanContext } from "./plan-context";
import type { RejectionReason, RejectionSummary, RoutePlan } from "./types";
import { must } from "./util";

export { cheaperLeg } from "./plan-context";

export function emptyRejections(): RejectionSummary {
  return {
    leg_unavailable: 0,
    leg_unpriced: 0,
    missing_home_leg: 0,
    min_nights_exceeded: 0,
    no_valid_allocation: 0,
    over_budget: 0,
    order_locked: 0,
  };
}

/**
 * Enumerates every ordered subset of cities that includes all required
 * cities, pruning early, and returns each feasible, in-budget plan.
 * Input must already have passed validateInput.
 */
export interface SearchStats {
  /** Complete orderings that reached allocation. */
  sequencesEvaluated: number;
  /** Allocation DP runs actually performed (cache misses). */
  allocationRuns: number;
}

export interface SearchOptions {
  removedMinNights?: number;
}

export function searchRoutes(
  input: TripInput,
  options?: SearchOptions,
): { routes: RoutePlan[]; rejections: RejectionSummary; stats: SearchStats } {
  const total = nightsBetween(input.startDate, input.endDate);
  const removedMinNights = options?.removedMinNights ?? 0;
  const cities = input.cities;
  const ctx = createPlanContext(input);
  const { cityById, resolveIntercity, canFlyOutTo, weight } = ctx;

  const events: AllocationEvent[] = input.fixedEvents.map((e) => ({
    cityId: e.cityId,
    firstNight: nightIndexOf(input.startDate, e.startDate),
    lastNight: nightIndexOf(input.startDate, e.endDate),
  }));
  const lockedOrder = input.lockedOrder ?? [];
  const lockIndex = new Map(lockedOrder.map((id, i) => [id, i]));
  const { startCity, endCity } = input;
  const required = new Set<string>([
    ...input.fixedEvents.map((e) => e.cityId),
    ...(input.mustInclude ?? []),
    ...(input.accepted ?? []),
    ...lockedOrder,
    ...(startCity !== undefined ? [startCity] : []),
    ...(endCity !== undefined ? [endCity] : []),
  ]);

  const dateTable = Array.from({ length: total + 1 }, (_, i) => dateOfNight(input.startDate, i));
  const dateAt = (i: number) => must(dateTable[i], "date");

  const rejections = emptyRejections();
  const reject = (r: RejectionReason) => {
    rejections[r] += 1;
  };
  const routes: RoutePlan[] = [];

  // Allocation depends on order only through event coverage, so orderings that
  // differ by permuting non-event cities between event cities share one result.
  // The cache lives for this call only; the domain layer keeps no module state.
  const eventCities = new Set(events.map((e) => e.cityId));
  const stats: SearchStats = { sequencesEvaluated: 0, allocationRuns: 0 };
  const allocCache = new Map<string, { startNight: number; nights: Map<string, number> } | null>();
  const allocate = (seq: string[]): { startNight: number; nights: number[] } | null => {
    const included = new Set(seq);
    const omittedMinNights = cities.reduce((sum, c) => sum + (included.has(c.id) ? 0 : c.minNights), 0);
    const targetNights = total - omittedMinNights - removedMinNights;

    // JSON keeps ids intact: joining with a delimiter collides on ids that contain it.
    const parts: (string | string[])[] = [];
    let segment: string[] = [];
    for (const id of seq) {
      if (eventCities.has(id)) {
        parts.push(segment.sort(), id);
        segment = [];
      } else segment.push(id);
    }
    parts.push(segment.sort());
    const key = JSON.stringify([parts, targetNights]);
    let hit = allocCache.get(key);
    if (hit === undefined) {
      stats.allocationRuns += 1;
      const r = allocateWindow(
        seq.map((id) => {
          const c = must(cityById.get(id), "city");
          const o: { id: string; minNights: number; maxNights?: number; weight: number } = {
            id,
            minNights: c.minNights,
            weight: weight.get(id) ?? 0,
          };
          if (c.maxNights !== undefined) o.maxNights = c.maxNights;
          return o;
        }),
        total,
        targetNights,
        events,
      );
      hit = r.ok ? { startNight: r.startNight, nights: new Map(seq.map((id, i) => [id, must(r.nights[i], "nights")])) } : null;
      allocCache.set(key, hit);
    }
    const cached = hit;
    return cached ? { startNight: cached.startNight, nights: seq.map((id) => must(cached.nights.get(id), "cached nights")) } : null;
  };

  const evaluate = (seq: string[]) => {
    const last = must(seq[seq.length - 1], "last city");
    if (endCity !== undefined && last !== endCity) return;
    const first = must(seq[0], "first city");
    const international = ctx.internationalOptions(first, last);
    if (!international) return reject("missing_home_leg");
    stats.sequencesEvaluated += 1;

    const alloc = allocate(seq);
    if (!alloc) return reject("no_valid_allocation");

    routes.push(ctx.buildPlan(seq, alloc.nights, alloc.startNight, dateAt, international));
  };

  const minOf = (id: string) => must(cityById.get(id), "city").minNights;

  const inSeq = new Set<string>();
  const extend = (seq: string[], usedMin: number, requiredPlaced: number) => {
    if (seq.length > 0 && requiredPlaced === required.size) evaluate(seq);
    const prev = seq[seq.length - 1];
    // The end city is last by definition: nothing may follow it.
    if (prev !== undefined && prev === endCity) {
      if (seq.length < cities.length) reject("order_locked");
      return;
    }
    for (const c of cities) {
      if (inSeq.has(c.id)) continue;
      if (prev === undefined && startCity !== undefined && c.id !== startCity) {
        reject("order_locked");
        continue;
      }
      const lockAt = lockIndex.get(c.id);
      if (lockAt !== undefined && lockAt > 0 && !inSeq.has(must(lockedOrder[lockAt - 1], "locked predecessor"))) {
        reject("order_locked");
        continue;
      }
      if (prev !== undefined) {
        const r = resolveIntercity(prev, c.id);
        if (r === "unavailable") {
          reject("leg_unavailable");
          continue;
        }
        if (r === "unpriced") {
          reject("leg_unpriced");
          continue;
        }
      }
      if (prev === undefined && !canFlyOutTo(c.id)) {
        reject("missing_home_leg");
        continue;
      }
      // Required cities not yet placed must still fit, so count their minimums too.
      let floor = usedMin + c.minNights;
      for (const id of required) if (id !== c.id && !inSeq.has(id)) floor += minOf(id);
      if (floor > total) {
        reject("min_nights_exceeded");
        continue;
      }
      inSeq.add(c.id);
      seq.push(c.id);
      extend(seq, usedMin + c.minNights, requiredPlaced + (required.has(c.id) ? 1 : 0));
      seq.pop();
      inSeq.delete(c.id);
    }
  };
  extend([], 0, 0);

  return { routes, rejections, stats };
}
