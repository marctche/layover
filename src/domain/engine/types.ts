import type { Money } from "../money/money";
import type { Leg, PriceSource } from "../trip/types";

export type EngineErrorCode =
  | "invalid_date"
  | "dates_reversed"
  | "too_many_cities"
  | "currency_mismatch"
  | "unknown_city"
  | "unknown_traveler"
  | "duplicate_id"
  | "invalid_city"
  | "no_travelers"
  | "missing_city_costs"
  | "event_out_of_range"
  | "invalid_option"
  | "city_required"
  | "no_feasible_route"
  | "traveler_mismatch"
  | "trip_too_long"
  | "invalid_leg"
  | "invalid_cost"
  | "invalid_preference"
  | "invalid_budget"
  | "events_conflict"
  | "home_is_city";

export interface EngineError {
  code: EngineErrorCode;
  message: string;
  path?: string;
  /** Present only on no_feasible_route. */
  rejections?: RejectionSummary;
  /** Present only on no_feasible_route: what dropping each droppable required city would give. */
  dropOptions?: DropOption[];
}

export interface DropOption {
  cityId: string;
  /** Feasible routes once this city is removed from the set. */
  feasibleCount: number;
  /** Cheapest feasible route without the city; null if still infeasible. */
  cheapest: RoutePlan | null;
}

export type RejectionReason =
  | "leg_unavailable"
  | "leg_unpriced"
  | "missing_home_leg"
  | "min_nights_exceeded"
  | "no_valid_allocation"
  | "over_budget"
  | "order_locked";

/**
 * Counts of pruned branches by reason. A pruned prefix counts once, so these
 * are not permutation counts. Counts only: no amounts, no traveler ids.
 */
export type RejectionSummary = Record<RejectionReason, number>;

export interface Stop {
  cityId: string;
  nights: number;
  firstNight: number;
  /** Date of the first night. */
  checkIn: string;
  /** Date after the last night. */
  checkOut: string;
}

export interface TravelerCost {
  travelerId: string;
  international: Money;
  intercity: Money;
  lodging: Money;
  daily: Money;
  total: Money;
  /** Which ticket form produced `international`. */
  internationalTicket: "one_way_pair" | "fare";
  /** Ceiling minus total. Only this traveler's own entry carries it. */
  headroom?: Money;
  /** True when total exceeds this traveler's budgetCeiling. Only this traveler's own entry carries it. */
  isOverBudget?: boolean;
  priceSources: PriceSource[];
}

export interface RouteMetrics {
  startDate: string;
  endDate: string;
  totalNights: number;
  totalCostPerTraveler: { travelerId: string; total: Money }[];
  groupTotal: Money;
  totalTravelMinutes: number;
  transfers: number;
  satisfaction: number;
  citiesIncluded: string[];
  citiesExcluded: string[];
  /** Intercity legs priced by distance heuristic rather than a quote. Empty when every leg is quoted. */
  estimatedLegs: { from: string; to: string }[];
  priceSources: PriceSource[];
  /** Anonymous count of travelers over budget. Omitted when fewer than 3 travelers. */
  overBudgetCount?: number;
}

/** Informational marker on one intercity leg of a route priced by `evaluateRoute`. */
export interface LegFlag {
  from: string;
  to: string;
  flag: "long_travel_day";
}

export interface RoutePlan {
  /** JSON array of city ids in visiting order, e.g. `["tokyo","seoul"]`. Unique per plan. */
  id: string;
  startDate: string;
  endDate: string;
  totalNights: number;
  stops: Stop[];
  intercityLegs: Leg[];
  travelerCosts: TravelerCost[];
  metrics: RouteMetrics;
  /** Set by `evaluateRoute` only. */
  legFlags?: LegFlag[];
}

export type AlternativeLabel =
  | "most_wanted"
  | "within_budget"
  | "more_balanced"
  | "cheapest"
  | "least_travel"
  | "pareto_alternative"
  | "runner_up";

export interface RouteAlternative {
  labels: AlternativeLabel[];
  route: RoutePlan;
}

export type RouteOptionsResult =
  | {
      ok: true;
      alternatives: RouteAlternative[];
      feasibleCount: number;
      paretoCount: number;
      rejections: RejectionSummary;
      stats: { sequencesEvaluated: number; allocationRuns: number };
    }
  | { ok: false; errors: EngineError[] };
