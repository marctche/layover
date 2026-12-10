import { money, type Money } from "../money/money";
import { deltaFor, type MoneyDelta } from "./compare";
import type { RoutePlan } from "./types";

export interface RouteDiff {
  fromId: string;
  toId: string;
  /** The viewer's own total, proposed minus baseline. Null if the viewer is not on the route. */
  viewerCost: MoneyDelta | null;
  travelMinutesDelta: number;
  nightsDelta: number;
  nightsByCity: { cityId: string; from: number; to: number; delta: number }[];
  order: { from: string[]; to: string[]; changed: boolean };
  citiesAdded: string[];
  citiesRemoved: string[];
  startDate: { from: string; to: string };
  endDate: { from: string; to: string };
  /**
   * The viewer's own headroom before and after, from their own ceiling. Null when the viewer has
   * no ceiling on the routes. Never carries anyone else's figures.
   */
  viewerBudget: { headroomBefore: Money; headroomAfter: Money; headroomDelta: Money; overBefore: boolean; overAfter: boolean } | null;
}

/**
 * What changed from `baseline` to `proposed`, for one traveler. Only that traveler's own cost and
 * budget entries are read, so the result is safe to show them without further redaction.
 */
export function diffRoutes(baseline: RoutePlan, proposed: RoutePlan, viewerId: string): RouteDiff {
  const a = baseline.travelerCosts.find((c) => c.travelerId === viewerId);
  const b = proposed.travelerCosts.find((c) => c.travelerId === viewerId);
  const nightsOf = (r: RoutePlan, id: string) => r.stops.find((s) => s.cityId === id)?.nights ?? 0;
  const from = baseline.stops.map((s) => s.cityId);
  const to = proposed.stops.map((s) => s.cityId);
  const cityIds = [...from, ...to.filter((id) => !from.includes(id))];
  const keptFrom = from.filter((id) => to.includes(id));
  const keptTo = to.filter((id) => from.includes(id));

  let viewerBudget: RouteDiff["viewerBudget"] = null;
  if (a?.headroom && b?.headroom) {
    viewerBudget = {
      headroomBefore: a.headroom,
      headroomAfter: b.headroom,
      headroomDelta: money(b.headroom.amountMinor - a.headroom.amountMinor, b.headroom.currency),
      overBefore: a.isOverBudget === true,
      overAfter: b.isOverBudget === true,
    };
  }
  return {
    fromId: baseline.id,
    toId: proposed.id,
    viewerCost: a && b ? deltaFor(a, b) : null,
    travelMinutesDelta: proposed.metrics.totalTravelMinutes - baseline.metrics.totalTravelMinutes,
    nightsDelta: proposed.totalNights - baseline.totalNights,
    nightsByCity: cityIds.map((cityId) => {
      const f = nightsOf(baseline, cityId);
      const t = nightsOf(proposed, cityId);
      return { cityId, from: f, to: t, delta: t - f };
    }),
    // Order compares the cities both routes share, so adding or cutting a city is not a reorder.
    order: { from, to, changed: keptFrom.join("\u0000") !== keptTo.join("\u0000") },
    citiesAdded: to.filter((id) => !from.includes(id)),
    citiesRemoved: from.filter((id) => !to.includes(id)),
    startDate: { from: baseline.startDate, to: proposed.startDate },
    endDate: { from: baseline.endDate, to: proposed.endDate },
    viewerBudget,
  };
}
