import type { RouteDiff } from "@/domain/engine/diff";
import type { AlternativeLabel } from "@/domain/engine/types";
import { formatDateSpan, formatDuration, formatNights, formatWhole, SOURCE_LABELS } from "@/domain/format";
import { money } from "@/domain/money/money";
import type { PriceSource } from "@/domain/trip/types";
import type { LabOutcome, LabPageView, LabSuggestion, RouteView, RoutesAvailability, RoutesPageView } from "@/server";
import { describeRunGaps, flightGapText, type RunGaps } from "@/server/pricing-gaps";
import type { LiveTrip } from "./live";

// The Routes and Lab payloads for window.LAYOVER_LIVE. Everything is built from the viewer's own
// read models (`getRoutesView`, `getLabView`, `applyLabAsk`), which carry only the viewer's own
// budget fit, so no other member's budget amount can reach this file. Money is formatted here so
// the page scripts only place strings.

const BADGE: Record<AlternativeLabel, string> = {
  most_wanted: "Most wanted",
  within_budget: "Within budget",
  more_balanced: "More balanced",
  cheapest: "Cheapest",
  least_travel: "Least travel",
  pareto_alternative: "Another option",
  runner_up: "Runner up",
};

export interface LivePart {
  key: "flights" | "legs" | "lodging" | "daily";
  label: string;
  /** The typical amount (the one the route total uses). */
  text: string;
  /** Low, Typical and High when the part has a spread; null for a single price. */
  tiers: { low: string; typical: string; high: string } | null;
  /** Where the number came from, e.g. "Saved quote, Estimate". Empty when nothing backs it. */
  source: string;
  minor: number;
}

export interface LiveLeg {
  from: string;
  to: string;
  fromId: string;
  toId: string;
  minutes: number;
  duration: string;
  mode: "flight" | "train" | "bus";
  source: string;
  estimated: boolean;
  longTravelDay: boolean;
}

export interface LiveRoute {
  /** The engine's route id; the Lab asks for the route by it. */
  id: string;
  n: number;
  badge: string;
  badgeClass: "badge--ink" | "badge--secondary";
  mostWanted: boolean;
  stops: { code: string; destId: string; name: string; nights: number }[];
  legs: LiveLeg[];
  nights: number;
  dates: string;
  startISO: string;
  endISO: string;
  travelMinutes: number;
  travel: string;
  /** "$2,450 to $2,780 per person". */
  price: string;
  /** Low, Typical and High per person; null when there is no spread. */
  priceTiers: { low: string; typical: string; high: string } | null;
  priceMinor: number;
  parts: LivePart[];
  /** Which kinds of source sit behind the total, e.g. "Saved quote, Estimate". */
  sources: string;
  fx: string[];
  stale: string | null;
  /** The viewer's own fit against their own ceiling. Null when they have none. */
  budget: { over: boolean; text: string } | null;
  topCities: string | null;
  summary: string[];
  /** Runner up only: cost and travel time against Route 1, computed from the two routes. */
  tradeoff: string | null;
}

/** Where a pricing run stands, for the pages that must not ask to refresh while one is going. */
export interface PricingNow {
  /** A run is queued or running (and not abandoned). */
  running: boolean;
  cities: { name: string; state: "pending" | "priced" | "missing" }[];
  flights: "pending" | "done";
}

export interface LiveRoutes {
  state: RoutesAvailability["state"];
  /** A pricing run is going. The page says so, shows its progress and offers no refresh; it updates itself when the run ends. */
  running: boolean;
  /** Progress of the running run, for the first paint. Empty when none is running. */
  progress: PricingNow["cities"];
  flightsPending: boolean;
  /** What the page says when there are no routes to show. */
  message: string | null;
  details: string[];
  /** Cities with no saved price. */
  gaps: { name: string; text: string }[];
  /** Set when only one route is shown: why there is no second. */
  onlyOne: string | null;
  /** What the last pricing run could not price, in plain words (daily spend, lodging, flight count). */
  notes: string[];
  /** The flights that came back empty, one line each. */
  flightLines: string[];
  stillPricing: string[];
  routes: LiveRoute[];
  currency: string;
  hasBudget: boolean;
  /** "Prices saved Nov 28" style note for the oldest saved quote. */
  oldest: string | null;
  lodgingIncluded: boolean;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

const sourceText = (sources: PriceSource[]) => [...new Set(sources)].map((s) => SOURCE_LABELS[s]).join(", ");
const whole = (minor: number, currency: string) => formatWhole(money(minor, currency));
/** Low, Typical and High as text. Null when there is no spread to show. */
export function tiers(t: { low: number; typical: number; high: number }, currency: string): { low: string; typical: string; high: string } | null {
  if (!(t.low < t.high) || t.low > t.typical || t.typical > t.high) return null;
  return { low: whole(t.low, currency), typical: whole(t.typical, currency), high: whole(t.high, currency) };
}

function codeMap(live: LiveTrip): (destId: string) => string {
  const byId = new Map(Object.values(live.cities).map((c) => [c.destId, c.code]));
  return (id) => byId.get(id) ?? id;
}

export function liveRoute(r: RouteView, n: number, live: LiveTrip): LiveRoute {
  const code = codeMap(live);
  const cur = r.cost.currency;
  const parts: LivePart[] = [
    { key: "flights", label: "Flights in and out", text: formatWhole(money(r.cost.international, cur)), tiers: null, source: sourceText(r.partSources.international), minor: r.cost.international },
    { key: "legs", label: "Between cities", text: formatWhole(money(r.cost.intercity, cur)), tiers: null, source: sourceText(r.partSources.intercity), minor: r.cost.intercity },
    { key: "lodging", label: "Lodging", text: whole(r.cost.lodging, cur), tiers: tiers(r.cost.lodgingRange, cur), source: sourceText(r.partSources.lodging), minor: r.cost.lodging },
    { key: "daily", label: "Daily spend", text: whole(r.cost.daily, cur), tiers: tiers(r.cost.dailyRange, cur), source: sourceText(r.partSources.daily), minor: r.cost.daily },
  ];
  const over = r.budget?.overBudget ?? false;
  return {
    id: r.id,
    n,
    badge: BADGE[r.labels[0] ?? "pareto_alternative"],
    badgeClass: r.labels[0] === "most_wanted" ? "badge--ink" : "badge--secondary",
    mostWanted: r.labels.includes("most_wanted"),
    stops: r.stops.map((s) => ({ code: code(s.cityId), destId: s.cityId, name: s.name, nights: s.nights })),
    legs: r.legs.map((g, i) => {
      const a = r.stops[i]!;
      const b = r.stops[i + 1]!;
      return {
        from: code(a.cityId),
        to: code(b.cityId),
        fromId: a.cityId,
        toId: b.cityId,
        minutes: g.minutes,
        duration: formatDuration(g.minutes),
        mode: g.mode,
        source: g.estimated ? "Estimate" : SOURCE_LABELS[g.source],
        estimated: g.estimated,
        longTravelDay: g.longTravelDay,
      };
    }),
    nights: r.totalNights,
    dates: formatDateSpan(r.startDate, r.endDate),
    startISO: r.startDate,
    endISO: r.endDate,
    travelMinutes: r.travelMinutes,
    travel: formatDuration(r.travelMinutes),
    price: `${whole(r.cost.total, cur)} per person`,
    priceTiers: tiers(r.cost.range, cur),
    priceMinor: r.cost.total,
    parts,
    sources: sourceText(r.sources),
    fx: r.fx.map((f) => `Converted at ${f.rate} on ${day(f.date)}`),
    stale: r.staleCities.length > 0 ? `${r.staleCities.join(", ")} ${r.staleCities.length === 1 ? "price is" : "prices are"} out of date` : null,
    budget: r.budget
      ? {
          over,
          text: over
            ? `Above your budget by about ${formatWhole(money(-r.budget.headroomMinor, cur))}`
            : `Within your budget with about ${formatWhole(money(r.budget.headroomMinor, cur))} to spare`,
        }
      : null,
    topCities: r.loveIt ? `${r.loveIt.covered} of ${r.loveIt.total}` : null,
    summary: r.summary,
    tradeoff: null,
  };
}

/** "Compared with Route 1: $320 more per person, 2 h less in transit." Null when the two match. */
export function tradeoffText(route: LiveRoute, top: LiveRoute, currency: string): string | null {
  const dCost = route.priceMinor - top.priceMinor;
  const dTime = route.travelMinutes - top.travelMinutes;
  const parts: string[] = [];
  if (dCost !== 0) parts.push(`${formatWhole(money(Math.abs(dCost), currency))} ${dCost > 0 ? "more" : "less"} per person`);
  if (dTime !== 0) parts.push(`${formatDuration(Math.abs(dTime))} ${dTime > 0 ? "more" : "less"} in transit`);
  return parts.length ? `Compared with Route ${top.n}: ${parts.join(", ")}.` : null;
}

function empty(state: RoutesAvailability["state"], over: Partial<LiveRoutes> = {}): LiveRoutes {
  return { state, running: false, progress: [], flightsPending: false, message: null, details: [], gaps: [], notes: [], flightLines: [], stillPricing: [], onlyOne: null, routes: [], currency: "", hasBudget: false, oldest: null, lodgingIncluded: false, ...over };
}

const CATEGORY_TEXT = { lodging: "lodging", daily_spend: "daily spend" } as const;

export const PRICING_MESSAGE = "Pricing your trip";

export function buildLiveRoutes(view: RoutesPageView, live: LiveTrip, stillPricing: string[], run: RunGaps | null = null, pricing: PricingNow | null = null): LiveRoutes {
  const built = buildRoutes(view, live, stillPricing, run);
  if (!pricing?.running) return built;
  // A run is going. Without routes the page says what is happening instead of what is missing (the last run's gaps are about to change).
  const tracking = { running: true, progress: pricing.cities, flightsPending: pricing.flights === "pending" };
  if (built.state === "no_prices" || built.state === "missing_prices") {
    return { ...built, ...tracking, message: PRICING_MESSAGE, gaps: [], notes: [], flightLines: [], details: [] };
  }
  // Locked, waiting, setup and none are not about prices, so a run does not change what they say.
  return built.state === "ready" ? { ...built, ...tracking } : built;
}

function buildRoutes(view: RoutesPageView, live: LiveTrip, stillPricing: string[], run: RunGaps | null): LiveRoutes {
  const a = view.availability;
  const nameById = new Map(Object.values(live.cities).map((c) => [c.destId, c.name]));
  const nameOf = (id: string) => nameById.get(id) ?? id;
  // Plain words on what the last run could not price. Cities are limited to the ones still missing now.
  const flightLines = run ? run.flightGaps.flatMap((g) => flightGapText(g, nameOf) ?? []) : [];
  const runNotes = (still: { dailySpend: string[]; lodging: string[] }) => (run ? describeRunGaps(run, nameOf, still) : []);
  const base = { stillPricing, currency: view.chrome.currency };
  switch (a.state) {
    case "locked":
      return empty("locked", { ...base, message: "Routes open once the coordinator moves the trip on from ranking cities." });
    case "waiting":
      return empty("waiting", { ...base, message: a.waitingOn.length ? `Waiting on ${a.waitingOn.join(", ")} to rank their cities.` : "Waiting on everyone to rank their cities." });
    case "setup":
      return empty("setup", { ...base, message: "Routes need a little more setup.", details: a.issues });
    case "no_prices":
      return empty("no_prices", { ...base, notes: runNotes({ dailySpend: [], lodging: [] }), flightLines, message: stillPricing.length ? "Prices are still coming in." : "No flight prices are saved yet." });
    case "missing_prices": {
      const daily = a.gaps.filter((g) => g.categories.includes("daily_spend")).map((g) => g.cityId);
      const lodging = a.gaps.filter((g) => g.categories.includes("lodging")).map((g) => g.cityId);
      return empty("missing_prices", {
        ...base,
        message: stillPricing.length ? "Some prices are still coming in." : "Routes need a price for every city first.",
        gaps: a.gaps.map((g) => ({ name: g.name, text: `No ${g.categories.map((c) => CATEGORY_TEXT[c]).join(" or ")} price for ${g.name}` })),
        notes: runNotes({ dailySpend: daily, lodging }),
        flightLines,
      });
    }
    case "none":
      return empty("none", { ...base, message: a.message, details: a.dropOptions.map((d) => `Without ${d.name}: ${d.feasibleCount} ${d.feasibleCount === 1 ? "route fits" : "routes fit"}`) });
    case "ready": {
      const routes = a.routes.map((r, i) => liveRoute(r, i + 1, live));
      const top = routes[0];
      for (const r of routes) {
        if (top && r !== top && a.routes[r.n - 1]?.labels.includes("runner_up")) r.tradeoff = tradeoffText(r, top, a.currency);
      }
      const gapCities = [...new Set((run?.flightGaps ?? []).flatMap((g) => [g.fromId, g.toId]).filter((id): id is string => id !== null).map(nameOf))];
      const onlyOne =
        routes.length === 1
          ? gapCities.length > 0
            ? `Only one route priced. Flights for ${gapCities.join(", ")} did not come back.`
            : "Only one route fits your dates and cities."
          : null;
      return empty("ready", {
        ...base,
        onlyOne,
        routes,
        hasBudget: a.hasBudget,
        currency: a.currency,
        lodgingIncluded: a.lodgingIncluded,
        oldest: a.oldestQuoteAt ? `Oldest saved quote ${day(a.oldestQuoteAt.slice(0, 10))}` : null,
        notes: runNotes({ dailySpend: [], lodging: [] }),
        flightLines,
      });
    }
  }
}

/** The trip page's headline: the viewer's own figure for the Most Wanted route, from the same data as the Routes page. */
export function headlineCost(routes: LiveRoutes): { price: string; sources: string } | null {
  // The headline is the Most Wanted route, same pick as the pricing run; first route if none carries the label.
  const best = routes.routes.find((r) => r.mostWanted) ?? routes.routes[0];
  return best ? { price: best.price, sources: best.sources } : null;
}

// ---------------------------------------------------------------- Lab

export interface LiveLabCity {
  code: string;
  destId: string;
  name: string;
  required: boolean;
  reason: string | null;
  minNights: number;
  maxNights: number | null;
}

export interface LiveSuggestion {
  id: string;
  label: string;
  edits: LabSuggestion["edits"];
}

export interface LiveLab {
  state: "ready" | "unavailable";
  message: string | null;
  routeN: number;
  /** How many routes the Routes page offers, for the route switch. */
  routeCount: number;
  baseline: LiveRoute | null;
  cities: LiveLabCity[];
  suggestions: LiveSuggestion[];
  currency: string;
  hasBudget: boolean;
  stillPricing: string[];
  /** Why there is nothing to try yet: the same account of what is missing the Routes page gives. Null when the Lab is ready. */
  explain: LiveRoutes | null;
}

export function buildLiveLab(view: LabPageView, live: LiveTrip, routeN: number, routeCount: number, stillPricing: string[], explain: LiveRoutes | null = null): LiveLab {
  const code = codeMap(live);
  return {
    state: view.state,
    message: view.message,
    routeN,
    routeCount,
    baseline: view.baseline ? liveRoute(view.baseline, routeN, live) : null,
    cities: view.cities.map((c) => ({ code: code(c.id), destId: c.id, name: c.name, required: c.required, reason: c.requiredReason, minNights: c.minNights, maxNights: c.maxNights })),
    suggestions: view.suggestions.map((s) => ({ id: s.id, label: s.label, edits: s.edits })),
    currency: view.currency,
    hasBudget: view.hasBudget,
    stillPricing,
    explain: view.state === "ready" ? null : explain,
  };
}

export interface LiveLabDiff {
  /** "Saves $320" or "Adds $210". Null when nothing changed. */
  cost: string | null;
  costMinor: number;
  travel: string | null;
  nights: string | null;
  dates: string;
  budget: { over: boolean; text: string } | null;
}

export type LiveLabOutcome =
  | { ok: true; evaluation: LiveRoute; diff: LiveLabDiff; suggestions: LiveSuggestion[]; note: string | null }
  | { ok: false; reasons: string[] };

function labDiff(d: RouteDiff, currency: string): LiveLabDiff {
  const delta = d.viewerCost?.total.amountMinor ?? 0;
  const signed = (n: number, more: string, less: string) => (n === 0 ? null : `${n > 0 ? more : less}`);
  const travel = signed(d.travelMinutesDelta, `${formatDuration(d.travelMinutesDelta)} more in transit`, `${formatDuration(d.travelMinutesDelta)} less in transit`);
  const nights = signed(d.nightsDelta, `${formatNights(d.nightsDelta)} longer`, `${formatNights(d.nightsDelta)} shorter`);
  const b = d.viewerBudget;
  return {
    cost: delta === 0 ? null : `${delta < 0 ? "Saves" : "Adds"} ${formatWhole(money(delta, currency))}`,
    costMinor: delta,
    travel,
    nights,
    dates: formatDateSpan(d.startDate.to, d.endDate.to),
    budget: b
      ? {
          over: b.overAfter,
          text: b.overAfter
            ? `Above your budget by about ${formatWhole(money(-b.headroomAfter.amountMinor, currency))}`
            : `Within your budget with about ${formatWhole(money(b.headroomAfter.amountMinor, currency))} to spare`,
        }
      : null,
  };
}

export function buildLiveLabOutcome(outcome: LabOutcome, live: LiveTrip, routeN: number, currency: string): LiveLabOutcome {
  if (!outcome.ok) return outcome;
  return {
    ok: true,
    evaluation: liveRoute(outcome.evaluation, routeN, live),
    diff: labDiff(outcome.diff, currency),
    suggestions: outcome.suggestions.map((s) => ({ id: s.id, label: s.label, edits: s.edits })),
    note: outcome.note,
  };
}
