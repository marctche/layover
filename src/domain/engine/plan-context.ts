import { sumMoney } from "../money/money";
import type { Leg, Quote, TripInput } from "../trip/types";
import {
  betterInternational,
  computeSatisfaction,
  computeTravelerCosts,
  fareCandidate,
  pairCandidate,
  SOURCE_RANK,
  sortSources,
  type InternationalCandidate,
  type InternationalOption,
} from "./costs";
import { estimateLeg } from "./estimate";
import { resolvePreferenceScores } from "./preferences";
import type { RoutePlan, Stop } from "./types";
import { must } from "./util";

const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
// Parsed, not string-compared, so "...00Z", "...00.000Z" and offsets order correctly. Missing or unparseable sorts oldest.
const fetchedMs = (l: Leg) => {
  const t = l.pricePerPerson.fetchedAt === undefined ? Number.NaN : Date.parse(l.pricePerPerson.fetchedAt);
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
};

/**
 * Cheapest wins; ties go to shorter, then by mode, then the more trustworthy
 * source, then the newest quote, so the choice never depends on input order.
 */
export function cheaperLeg(a: Leg, b: Leg): Leg {
  const d =
    a.pricePerPerson.price.amountMinor - b.pricePerPerson.price.amountMinor ||
    a.durationMinutes - b.durationMinutes ||
    cmp(a.mode, b.mode) ||
    SOURCE_RANK[a.pricePerPerson.source] - SOURCE_RANK[b.pricePerPerson.source] ||
    fetchedMs(b) - fetchedMs(a);
  return d <= 0 ? a : b;
}

export type Resolved = { leg: Leg; estimated: boolean } | "unavailable" | "unpriced";

/**
 * Pricing, leg resolution and plan assembly shared by the route search and by evaluateRoute, so a
 * route priced one way is priced identically the other. Input must already have passed validateInput.
 */
export function createPlanContext(input: TripInput) {
  const cities = input.cities;
  const cityById = new Map(cities.map((c) => [c.id, c]));

  // When several modes serve the same pair, the cheapest wins (v1 limitation).
  const legs = new Map<string, Leg>();
  for (const l of input.legs) {
    if (l.from === l.to) continue;
    const key = `${l.from}\u0000${l.to}`;
    const prev = legs.get(key);
    legs.set(key, prev ? cheaperLeg(prev, l) : l);
  }
  const leg = (from: string, to: string) => legs.get(`${from}\u0000${to}`);

  // Pairs searched and confirmed to have no service. A priced leg always wins over this.
  const unavailable = new Set((input.unavailablePairs ?? []).map((p) => `${p.from}\u0000${p.to}`));
  const located = (id: string) => {
    const c = cityById.get(id);
    return c && c.lat !== undefined && c.lng !== undefined ? { id, lat: c.lat, lng: c.lng } : undefined;
  };
  const estimates = new Map<string, Leg | null>();
  /** Intercity leg: priced, else unavailable, else estimated from coordinates, else unpriced. */
  const resolveIntercity = (from: string, to: string): Resolved => {
    const priced = leg(from, to);
    if (priced) return { leg: priced, estimated: false };
    const key = `${from}\u0000${to}`;
    if (unavailable.has(key)) return "unavailable";
    let est = estimates.get(key);
    if (est === undefined) {
      const a = located(from);
      const b = located(to);
      est = a && b ? estimateLeg(a, b, input.currency) : null;
      estimates.set(key, est);
    }
    return est ? { leg: est, estimated: true } : "unpriced";
  };

  // Fares reduced per (home, outboundTo, returnFrom) with the same order as the
  // final choice, so duplicates never depend on input order.
  const fares = new Map<string, InternationalCandidate>();
  const fareOutbound = new Set<string>();
  for (const f of input.longHaulFares ?? []) {
    const key = JSON.stringify([f.home, f.outboundTo, f.returnFrom]);
    const cand = fareCandidate(f);
    const prev = fares.get(key);
    fares.set(key, prev ? betterInternational(prev, cand) : cand);
    fareOutbound.add(JSON.stringify([f.home, f.outboundTo]));
  }

  const lodging = new Map<string, Quote>(input.cityCosts.map((c) => [c.cityId, c.lodgingPerPersonPerNight]));
  const daily = new Map<string, Quote>(input.cityCosts.map((c) => [c.cityId, c.dailySpendPerPerson]));

  const pinnedCityIds = [...(input.mustInclude ?? []), ...input.fixedEvents.map((e) => e.cityId)];
  const resolvedScores = resolvePreferenceScores(input.preferences, input.preferenceBoards, pinnedCityIds);
  const weight = new Map<string, number>();
  for (const [pairKey, entry] of resolvedScores) {
    const cityId = pairKey.slice(pairKey.indexOf("\u0000") + 1);
    weight.set(cityId, (weight.get(cityId) ?? 0) + entry.weight);
  }

  const travelerIds = input.travelers.map((t) => t.id);

  // Reachable at trip start by a one-way leg or by any fare flying into the city.
  const canFlyOutTo = (cityId: string) =>
    input.travelers.every((t) => leg(t.home, cityId) !== undefined || fareOutbound.has(JSON.stringify([t.home, cityId])));

  // Best way for one home to fly into `first` and out of `last`; cached per triple.
  const intlCache = new Map<string, InternationalOption | null>();
  const internationalFor = (home: string, first: string, last: string): InternationalOption | null => {
    const key = JSON.stringify([home, first, last]);
    const hit = intlCache.get(key);
    if (hit !== undefined) return hit;
    const out = leg(home, first);
    const back = leg(last, home);
    const pair = out && back ? pairCandidate(out, back) : undefined;
    const fare = fares.get(key);
    const best = pair && fare ? betterInternational(fare, pair) : (fare ?? pair);
    const result: InternationalOption | null = best
      ? {
          priceMinor: best.priceMinor,
          outboundMinutes: best.outboundMinutes,
          returnMinutes: best.returnMinutes,
          sources: best.sources,
          ticket: best.ticket,
        }
      : null;
    intlCache.set(key, result);
    return result;
  };

  /** Each traveler's international option for this route's first and last city; null if any lacks one. */
  const internationalOptions = (first: string, last: string): Map<string, InternationalOption> | null => {
    const international = new Map<string, InternationalOption>();
    for (const t of input.travelers) {
      const opt = internationalFor(t.home, first, last);
      if (!opt) return null;
      international.set(t.id, opt);
    }
    return international;
  };

  /**
   * Assembles the plan for an ordered sequence whose nights are already allocated. `dateAtNight`
   * maps a night index (relative to the allocation's own origin) to a calendar date.
   */
  const buildPlan = (
    seq: readonly string[],
    nights: readonly number[],
    startNight: number,
    dateAtNight: (night: number) => string,
    international: ReadonlyMap<string, InternationalOption>,
  ): RoutePlan => {
    let cursor = startNight;
    const stops: Stop[] = seq.map((cityId, i) => {
      const n = must(nights[i], "nights");
      const stop: Stop = {
        cityId,
        nights: n,
        firstNight: cursor,
        checkIn: dateAtNight(cursor),
        checkOut: dateAtNight(cursor + n),
      };
      cursor += n;
      return stop;
    });
    const effectiveStartDate = dateAtNight(startNight);
    const effectiveEndDate = dateAtNight(cursor);
    const totalNights = cursor - startNight;

    const resolved = seq.slice(1).map((id, i) => {
      const from = must(seq[i], "city");
      const r = resolveIntercity(from, id);
      if (typeof r === "string") throw new Error("intercity leg unresolved after pruning");
      return { r, from, to: id };
    });
    const intercityLegs = resolved.map((x) => x.r.leg);
    const estimatedLegs = resolved.filter((x) => x.r.estimated).map((x) => ({ from: x.from, to: x.to }));

    const travelerCosts = computeTravelerCosts({
      currency: input.currency,
      travelers: input.travelers,
      stops,
      intercityLegs,
      international,
      lodging,
      daily,
    });

    // Budgets are soft: over-budget routes stay feasible and carry an anonymous count for 3+ travelers.
    const overBudgetCount = input.travelers.reduce((count, t, i) => {
      const c = must(travelerCosts[i], "traveler cost");
      return count + (t.budgetCeiling !== undefined && c.total.amountMinor > t.budgetCeiling.amountMinor ? 1 : 0);
    }, 0);

    const intercityMinutes = intercityLegs.reduce((n, l) => n + l.durationMinutes, 0);
    const intlMinutes = [...international.values()].reduce((n, o) => n + o.outboundMinutes + o.returnMinutes, 0);
    const included = new Set(seq);
    const metrics: RoutePlan["metrics"] = {
      startDate: effectiveStartDate,
      endDate: effectiveEndDate,
      totalNights,
      totalCostPerTraveler: travelerCosts.map((c) => ({ travelerId: c.travelerId, total: c.total })),
      groupTotal: sumMoney(
        travelerCosts.map((c) => c.total),
        input.currency,
      ),
      // Mean international minutes per traveler, rounded: travelers fly different legs.
      totalTravelMinutes: intercityMinutes + Math.round(intlMinutes / input.travelers.length),
      transfers: intercityLegs.length,
      satisfaction: computeSatisfaction(input.preferences, travelerIds, stops, input.preferenceBoards, pinnedCityIds, resolvedScores),
      citiesIncluded: [...seq],
      citiesExcluded: cities.filter((c) => !included.has(c.id)).map((c) => c.id),
      estimatedLegs,
      priceSources: sortSources(travelerCosts.flatMap((c) => c.priceSources)),
    };
    if (input.travelers.length >= 3) {
      metrics.overBudgetCount = overBudgetCount;
    }
    return {
      id: JSON.stringify(seq),
      startDate: effectiveStartDate,
      endDate: effectiveEndDate,
      totalNights,
      stops,
      intercityLegs,
      travelerCosts,
      metrics,
    };
  };

  return { cityById, resolveIntercity, canFlyOutTo, internationalOptions, weight, buildPlan };
}

export type PlanContext = ReturnType<typeof createPlanContext>;
