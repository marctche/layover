import type { TripInput } from "../trip/types";
import { resolvePreferenceScores } from "./preferences";
import type { AlternativeLabel, RouteAlternative, RoutePlan } from "./types";
import { must } from "./util";

export const DEFAULT_MAX_ALTERNATIVES = 3;

const cost = (r: RoutePlan) => r.metrics.groupTotal.amountMinor;
const minutes = (r: RoutePlan) => r.metrics.totalTravelMinutes;
const sat = (r: RoutePlan) => r.metrics.satisfaction;
// Raw count from travelerCosts, used only when the trip has 3+ travelers (see comparators).
const overCount = (r: RoutePlan) => r.travelerCosts.filter((c) => c.isOverBudget).length;
const byId = (a: RoutePlan, b: RoutePlan) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function dominates(a: RoutePlan, b: RoutePlan): boolean {
  const noWorse = cost(a) <= cost(b) && minutes(a) <= minutes(b) && sat(a) >= sat(b);
  const better = cost(a) < cost(b) || minutes(a) < minutes(b) || sat(a) > sat(b);
  return noWorse && better;
}

/**
 * Non-dominated routes on (groupTotal min, travel minutes min, satisfaction max).
 * Sweeps in cost order: any dominator sorts before the route it dominates, so
 * comparing against the front built so far is enough (domination is transitive).
 */
export function paretoFront(routes: readonly RoutePlan[]): RoutePlan[] {
  const sorted = [...routes].sort((a, b) => cost(a) - cost(b) || minutes(a) - minutes(b) || sat(b) - sat(a));
  const front: RoutePlan[] = [];
  for (const r of sorted) if (!front.some((f) => dominates(f, r))) front.push(r);
  return front.sort(byId);
}

export type Objective = "cheapest" | "most_wanted" | "least_travel";

type Comparator = (a: RoutePlan, b: RoutePlan) => number;

// Each objective's primary key, then deterministic tie-breaks. `budgetAware` adds the private
// over-budget count as a late tie-break; it is off for trips under three travelers, where that
// tie-break would let a viewer infer another member's budget from route order or labels.
function comparators(budgetAware: boolean): Record<Objective, Comparator> {
  const over = (a: RoutePlan, b: RoutePlan) => (budgetAware ? overCount(a) - overCount(b) : 0);
  return {
    cheapest: (a, b) => cost(a) - cost(b) || minutes(a) - minutes(b) || sat(b) - sat(a) || over(a, b) || byId(a, b),
    most_wanted: (a, b) => sat(b) - sat(a) || cost(a) - cost(b) || minutes(a) - minutes(b) || over(a, b) || byId(a, b),
    least_travel: (a, b) => minutes(a) - minutes(b) || cost(a) - cost(b) || sat(b) - sat(a) || over(a, b) || byId(a, b),
  };
}

export const OBJECTIVES: readonly Objective[] = ["cheapest", "most_wanted", "least_travel"];

export function bestFor(objective: Objective, routes: readonly RoutePlan[], budgetAware = true): RoutePlan | null {
  if (routes.length === 0) return null;
  return [...routes].sort(comparators(budgetAware)[objective])[0] ?? null;
}

/** How different two plans are: cities, then order, then night counts. */
function distance(a: RoutePlan, b: RoutePlan): number {
  const aIds = a.stops.map((s) => s.cityId);
  const bIds = b.stops.map((s) => s.cityId);
  const symmetric = aIds.filter((x) => !bIds.includes(x)).length + bIds.filter((x) => !aIds.includes(x)).length;
  const sameSet = symmetric === 0;
  const orderDiffers = sameSet && aIds.join() !== bIds.join();
  let nightsDiff = 0;
  for (const s of a.stops) {
    const other = b.stops.find((t) => t.cityId === s.cityId);
    if (other) nightsDiff += Math.abs(other.nights - s.nights);
  }
  return symmetric * 10 + (orderDiffers ? 5 : 0) + nightsDiff;
}

const LABEL_ORDER: readonly AlternativeLabel[] = ["most_wanted", "within_budget", "more_balanced", "cheapest", "least_travel", "pareto_alternative", "runner_up"];

/**
 * More Balanced: among ALL feasible routes (not just the Pareto front, since a route covering more
 * friends is often dominated), the one that gives at least one optional Love it city to strictly
 * more travelers than Most Wanted, without adding a Pass and without losing more than one raw
 * satisfaction point per traveler. Returns null when nothing qualifies. Reads raw boards inside the
 * trusted boundary and exposes only the chosen route.
 */
function moreBalanced(input: TripInput, routes: readonly RoutePlan[], mostWanted: RoutePlan, budgetAware: boolean): RoutePlan | null {
  const pinned = new Set<string>([...(input.mustInclude ?? []), ...input.fixedEvents.map((e) => e.cityId)]);
  const travelerIds = new Set(input.travelers.map((t) => t.id));
  const favorites: Set<string>[] = [];
  for (const board of input.preferenceBoards ?? []) {
    if (!travelerIds.has(board.travelerId)) continue;
    const loved = new Set(board.loveIt.filter((id) => !pinned.has(id)));
    if (loved.size > 0) favorites.push(loved);
  }
  if (favorites.length === 0) return null;

  const coverage = (r: RoutePlan) => {
    const included = new Set(r.stops.map((s) => s.cityId));
    return favorites.filter((fav) => [...fav].some((id) => included.has(id))).length;
  };
  const scores = resolvePreferenceScores(input.preferences, input.preferenceBoards, pinned);
  const passes = (r: RoutePlan) => {
    let n = 0;
    for (const t of input.travelers) for (const s of r.stops) if (scores.get(`${t.id}\u0000${s.cityId}`)?.skip) n += 1;
    return n;
  };

  const cmax = coverage(mostWanted);
  const vmax = passes(mostWanted);
  const floor = sat(mostWanted) - input.travelers.length;
  const pool = routes
    .filter((r) => sat(r) >= floor && passes(r) <= vmax)
    .map((r) => ({ r, c: coverage(r) }))
    .filter((x) => x.c > cmax);
  if (pool.length === 0) return null;
  const over = (a: RoutePlan, b: RoutePlan) => (budgetAware ? overCount(a) - overCount(b) : 0);
  pool.sort((a, b) => b.c - a.c || sat(b.r) - sat(a.r) || cost(a.r) - cost(b.r) || minutes(a.r) - minutes(b.r) || over(a.r, b.r) || byId(a.r, b.r));
  return pool[0]!.r;
}

/**
 * True when at least one traveler has a non-pinned preference that moves satisfaction: a board
 * with a placed city or a nonzero legacy score. Without one, satisfaction ties across every route
 * and "Most wanted" would mean nothing.
 */
function hasWantedSignal(input: TripInput): boolean {
  const pinned = new Set<string>([...(input.mustInclude ?? []), ...input.fixedEvents.map((e) => e.cityId)]);
  const travelerIds = new Set(input.travelers.map((t) => t.id));
  for (const p of input.preferences) {
    if (travelerIds.has(p.travelerId) && !pinned.has(p.cityId) && p.score !== 0) return true;
  }
  for (const board of input.preferenceBoards ?? []) {
    if (!travelerIds.has(board.travelerId)) continue;
    if ([...board.loveIt, ...board.sure, ...board.pass].some((id) => !pinned.has(id))) return true;
  }
  return false;
}

/**
 * Chooses the routes to show. Priority when slots are scarce: Most Wanted, the within-budget
 * anchor, More Balanced, Cheapest, Least Travel, then farthest-apart Pareto fillers. A route that
 * wins several labels takes one slot. With no preferences anywhere, Most Wanted is neither labelled nor
 * given a slot. Under three travelers every budget-dependent choice is off.
 */
export function selectAlternatives(
  input: TripInput,
  routes: readonly RoutePlan[],
  max: number = DEFAULT_MAX_ALTERNATIVES,
): { alternatives: RouteAlternative[]; paretoCount: number } {
  const budgetAware = input.travelers.length >= 3;
  const front = paretoFront(routes);
  const mostWanted = bestFor("most_wanted", front, budgetAware);
  if (!mostWanted) return { alternatives: [], paretoCount: 0 };
  const cheapest = bestFor("cheapest", front, budgetAware);
  const leastTravel = bestFor("least_travel", front, budgetAware);
  const balanced = moreBalanced(input, routes, mostWanted, budgetAware);
  const anchor =
    budgetAware && input.travelers.some((t) => t.budgetCeiling !== undefined) && overCount(mostWanted) > 0
      ? bestFor("cheapest", routes.filter((r) => overCount(r) === 0), true)
      : null;

  const wanted = hasWantedSignal(input);
  const chosen: RoutePlan[] = [];
  const take = (r: RoutePlan | null) => {
    if (r && chosen.length < max && !chosen.some((c) => c.id === r.id)) chosen.push(r);
  };
  if (wanted) take(mostWanted);
  take(anchor);
  take(balanced);
  take(cheapest);
  take(leastTravel);
  while (chosen.length < max) {
    const rest = front.filter((r) => !chosen.some((c) => c.id === r.id));
    if (rest.length === 0) break;
    const needsWithinBudget = budgetAware && chosen.every((c) => overCount(c) > 0);
    const pool = needsWithinBudget ? rest.filter((r) => overCount(r) === 0) : [];
    const candidates = pool.length > 0 ? pool : rest;
    const scored = candidates.map((r) => ({ r, d: Math.min(...chosen.map((c) => distance(c, r))) }));
    scored.sort((a, b) => b.d - a.d || cost(a.r) - cost(b.r) || byId(a.r, b.r));
    chosen.push(must(scored[0], "filler").r);
  }

  // Always offer a second route when a second feasible plan exists, even a dominated one. Prefer a
  // different city order or set; fall back to a different night split. Cheapest first, then least travel.
  let runnerUp: RoutePlan | null = null;
  if (max >= 2 && chosen.length === 1) {
    const sequence = (r: RoutePlan) => r.stops.map((s) => s.cityId).join(",");
    const top = must(chosen[0], "top route");
    const others = routes.filter((r) => r.id !== top.id);
    const byCost = (a: RoutePlan, b: RoutePlan) => cost(a) - cost(b) || minutes(a) - minutes(b) || byId(a, b);
    const differentOrder = others.filter((r) => sequence(r) !== sequence(top)).sort(byCost)[0];
    runnerUp = differentOrder ?? [...others].sort(byCost)[0] ?? null;
    if (runnerUp) chosen.push(runnerUp);
  }

  const alternatives = chosen.map((route): RouteAlternative => {
    const labels = new Set<AlternativeLabel>();
    if (wanted && route.id === mostWanted.id) labels.add("most_wanted");
    if (anchor && route.id === anchor.id) labels.add("within_budget");
    if (balanced && route.id === balanced.id) labels.add("more_balanced");
    if (cheapest && route.id === cheapest.id) labels.add("cheapest");
    if (leastTravel && route.id === leastTravel.id) labels.add("least_travel");
    if (runnerUp && route.id === runnerUp.id) labels.add("runner_up");
    if (labels.size === 0) labels.add("pareto_alternative");
    return { route, labels: LABEL_ORDER.filter((l) => labels.has(l)) };
  });
  return { alternatives, paretoCount: front.length };
}
