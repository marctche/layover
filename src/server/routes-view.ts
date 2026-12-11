// Read models for the Compare routes page and the private Lab. The engine runs live on the saved
// trip with ONLY the viewer's own budget ceiling loaded, so no other member's budget is ever read,
// and every route still passes through the engine's redaction before it becomes a view.
import { diffRoutes, type RouteDiff } from "@/domain/engine/diff";
import { applyLabEdits, type LabEdit } from "@/domain/engine/lab-edits";
import { evaluateRoute, type StopSpec } from "@/domain/engine/evaluate";
import { generateRouteOptions } from "@/domain/engine/generate";
import { redactForViewer, redactOptionsForViewer } from "@/domain/engine/redact";
import type { AlternativeLabel, EngineError, RejectionSummary, RoutePlan } from "@/domain/engine/types";
import { labNote, routeSummary } from "@/domain/narrate";
import { money } from "@/domain/money/money";
import type { RouteOptionsResult } from "@/domain/engine/types";
import type { Money } from "@/domain/money/money";
import type { PriceSource, TripInput } from "@/domain/trip/types";
import { requireMember, requireUser } from "./access";
import { ENGINE_VERSION, HOME_ID, buildEngineInput, hashEngineInput, type CityCostPick, type EngineInputIssue } from "./engine-input";
import { ServiceError } from "./errors";
import { labAskInput, parseInput, tripScopedInput } from "./schemas";
import { loadEngineSnapshot } from "./scenarios";
import type { Services } from "./workspace";
import { getTripWorkspaceView, type TripWorkspaceView } from "./workspace-views";

// ---------------------------------------------------------------- shapes

export interface StopView {
  cityId: string;
  name: string;
  countryCode: string | null;
  nights: number;
  checkIn: string;
  checkOut: string;
}

export interface LegView {
  fromName: string;
  toName: string;
  minutes: number;
  mode: "flight" | "train" | "bus";
  source: PriceSource;
  estimated: boolean;
  longTravelDay: boolean;
}

/** The viewer's own cost for one route, in minor units of `currency`. */
export interface CostView {
  currency: string;
  total: number;
  international: number;
  intercity: number;
  lodging: number;
  daily: number;
  /** The total at the low and high price tiers of lodging and daily spend. Equal to `total` when only one tier is known. */
  range: { low: number; high: number };
  lodgingRange: { low: number; high: number };
  dailyRange: { low: number; high: number };
}

/** Where each part of the cost came from. A part with no entry has no price behind it. */
export interface PartSources {
  international: PriceSource[];
  intercity: PriceSource[];
  lodging: PriceSource[];
  daily: PriceSource[];
}

/** A conversion applied to a stored price: the rate and the day it was read. */
export interface FxNote {
  rate: number;
  date: string;
}

export interface RouteView {
  id: string;
  labels: AlternativeLabel[];
  stops: StopView[];
  legs: LegView[];
  startDate: string;
  endDate: string;
  totalNights: number;
  travelMinutes: number;
  cost: CostView;
  sources: PriceSource[];
  partSources: PartSources;
  /** Conversions behind this route's lodging and daily spend, one per distinct rate and date. */
  fx: FxNote[];
  /** Cities on this route whose lodging or daily spend is past its expiry. */
  staleCities: string[];
  /** The viewer's own fit against their own ceiling. Null when they have not set one. */
  budget: { overBudget: boolean; headroomMinor: number } | null;
  /** How many of the viewer's own Love it cities the route includes. Null when they have none. */
  loveIt: { covered: number; total: number } | null;
  summary: string[];
}

export interface RejectionLine {
  reason: keyof RejectionSummary;
  count: number;
}

export type RoutesAvailability =
  | { state: "locked" }
  | { state: "waiting"; waitingOn: string[] }
  | { state: "setup"; issues: string[] }
  | { state: "no_prices" }
  | {
      /** Some city has no stored lodging or daily spend price at all. Routes wait rather than show a zero. */
      state: "missing_prices";
      gaps: { cityId: string; name: string; categories: ("lodging" | "daily_spend")[] }[];
    }
  | {
      state: "none";
      message: string;
      rejections: RejectionLine[];
      /** What dropping each droppable city would give: only the count and the viewer's own cost. */
      dropOptions: { cityId: string; name: string; feasibleCount: number; cheapestCost: number | null }[];
    }
  | {
      state: "ready";
      routes: RouteView[];
      /** Honest framing for the cost numbers. */
      lodgingIncluded: boolean;
      /** Oldest saved quote behind any price, when there is one. */
      oldestQuoteAt: string | null;
      hasBudget: boolean;
      currency: string;
    };

/**
 * The few trip facts the page chrome needs. Deliberately not the whole workspace view, which
 * carries every member's budget band: nothing about anyone else's budget reaches these pages.
 */
export interface PageChrome {
  tripId: string;
  tripName: string;
  viewerRole: TripWorkspaceView["viewerRole"];
  stage: TripWorkspaceView["stage"];
  startDate: string | null;
  endDate: string | null;
  currency: string;
  notifications: TripWorkspaceView["notifications"];
}

function chromeOf(w: TripWorkspaceView): PageChrome {
  return {
    tripId: w.trip.id,
    tripName: w.trip.name,
    viewerRole: w.viewerRole,
    stage: w.stage,
    startDate: w.trip.startDate,
    endDate: w.trip.endDate,
    currency: w.trip.baseCurrency,
    notifications: w.notifications,
  };
}

export interface RoutesPageView {
  chrome: PageChrome;
  availability: RoutesAvailability;
}

// ---------------------------------------------------------------- engine load

interface Loaded {
  input: TripInput;
  /** The engine input before the viewer's ceiling and display names were added. What the engine runs on. */
  engineInput: TripInput;
  /**
   * Hash of the group-wide input (no viewer-specific rows), set only when this viewer's input
   * equals it, so the saved group scenario is theirs to read. Null when a `mine` price of
   * theirs changes the numbers: that run is private and never saved.
   */
  sharedHash: string | null;
  ceiling: Money | null;
  /** Zero lodging and daily rows are placeholders, not prices, so they are not listed as a source. */
  hideSyntheticSource: boolean;
  /** The stored row behind each city price the engine used. */
  picks: CityCostPick[];
  hasBudget: boolean;
  oldestQuoteAt: string | null;
  nameOf: (cityId: string) => string;
  countryOf: (cityId: string) => string | null;
  loveIt: ReadonlySet<string>;
}

type LoadResult = { ok: true; loaded: Loaded } | { ok: false; availability: RoutesAvailability };

const NO_ACCESS: RoutesAvailability = { state: "locked" };

/**
 * Builds the engine input for this viewer. Only the viewer's own ceiling is attached, and only
 * when it is in the trip currency (the engine never converts). Everything else is shared trip data.
 */
async function loadForViewer(store: Services, tripId: string, viewerId: string, workspace: TripWorkspaceView, now: Date): Promise<LoadResult> {
  if (workspace.stage === "suggest_and_rate") return { ok: false, availability: NO_ACCESS };
  if (workspace.stage === "rank_cities" && !workspace.readyForRoutes) {
    return { ok: false, availability: { state: "waiting", waitingOn: workspace.waitingOn } };
  }
  const [snapshot, budget] = await Promise.all([loadEngineSnapshot(store, tripId), store.getBudget(tripId, viewerId)]);
  const grouped = buildEngineInput(snapshot, now);
  if (!grouped.ok) return { ok: false, availability: { state: "setup", issues: grouped.issues.map(issueText) } };
  if (grouped.missingCityCosts.length > 0) {
    const names = new Map(snapshot.destinations.map((d) => [d.id, d.name.split(",")[0] ?? d.name]));
    const by = new Map<string, ("lodging" | "daily_spend")[]>();
    for (const g of grouped.missingCityCosts) by.set(g.cityId, [...(by.get(g.cityId) ?? []), g.category]);
    const gaps = [...by.entries()].map(([cityId, categories]) => ({ cityId, name: names.get(cityId) ?? cityId, categories }));
    return { ok: false, availability: { state: "missing_prices", gaps } };
  }
  // The viewer's own `mine` prices count for them only. When none apply the input is the group's.
  const own = buildEngineInput(snapshot, now, viewerId);
  if (!own.ok) return { ok: false, availability: { state: "setup", issues: own.issues.map(issueText) } };
  const groupHash = hashEngineInput(grouped.input);
  const sharedHash = hashEngineInput(own.input) === groupHash ? groupHash : null;

  const engineInput = own.input;
  const input: TripInput = structuredClone(engineInput);
  const hasBudget = budget !== null && budget.ceilingMinor !== null && budget.currency === input.currency;
  const ceiling = hasBudget ? money(budget.ceilingMinor as number, input.currency) : null;
  if (ceiling) {
    input.travelers = input.travelers.map((t) => (t.id === viewerId ? { ...t, budgetCeiling: ceiling } : t));
  }
  // Display names only: the engine quotes them back in its messages, so give it the short form.
  input.cities = input.cities.map((c) => ({ ...c, name: c.name.split(",")[0] ?? c.name }));
  const names = new Map(input.cities.map((c) => [c.id, c.name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  const countries = new Map(workspace.countries.flatMap((g) => g.cities.map((c) => [c.id, c.countryCode] as const)));
  const countryOf = (id: string) => countries.get(id) ?? null;

  const pinned = new Set([...(input.mustInclude ?? []), ...input.fixedEvents.map((e) => e.cityId)]);
  const board = input.preferenceBoards?.find((b) => b.travelerId === viewerId);
  const loveIt = new Set((board?.loveIt ?? []).filter((id) => !pinned.has(id)));

  const live = [...input.legs.map((l) => l.pricePerPerson), ...(input.longHaulFares ?? []).map((f) => f.pricePerPerson)];
  const fetched = live.filter((q) => q.source === "live" && q.fetchedAt).map((q) => q.fetchedAt as string).sort();
  const hasSyntheticQuote = live.some((q) => q.source === "synthetic");
  const lodgingEntered = input.cityCosts.some((c) => c.lodgingPerPersonPerNight.source !== "synthetic");
  return { ok: true, loaded: { input, engineInput, sharedHash, ceiling, hideSyntheticSource: !lodgingEntered && !hasSyntheticQuote, picks: own.cityCostPicks, hasBudget, oldestQuoteAt: fetched[0] ?? null, nameOf, countryOf, loveIt } };
}

function issueText(issue: EngineInputIssue): string {
  return issue.message;
}

// ---------------------------------------------------------------- route views

function routeView(route: RoutePlan, labels: AlternativeLabel[], l: Loaded, viewerId: string): RouteView {
  const mine = route.travelerCosts.find((c) => c.travelerId === viewerId);
  if (!mine) throw new ServiceError("internal", "Viewer is not a traveler on this route.");
  const flagged = new Set((route.legFlags ?? []).filter((f) => f.flag === "long_travel_day").map((f) => `${f.from}\u0000${f.to}`));
  const estimated = new Set(route.metrics.estimatedLegs.map((e) => `${e.from}\u0000${e.to}`));
  const cur = mine.total.currency;
  const tier = (kind: "lodgingRange" | "dailySpendRange", mid: "lodgingPerPersonPerNight" | "dailySpendPerPerson") => {
    let low = 0;
    let high = 0;
    for (const s of route.stops) {
      const c = l.input.cityCosts.find((x) => x.cityId === s.cityId);
      const midMinor = c?.[mid].price.amountMinor ?? 0;
      low += (c?.[kind]?.low.amountMinor ?? midMinor) * s.nights;
      high += (c?.[kind]?.high.amountMinor ?? midMinor) * s.nights;
    }
    return { low, high };
  };
  const lodgingRange = tier("lodgingRange", "lodgingPerPersonPerNight");
  const dailyRange = tier("dailySpendRange", "dailySpendPerPerson");
  const total = mine.total.amountMinor;
  const stopIds = new Set(route.stops.map((s) => s.cityId));
  const picked = (category: CityCostPick["category"]) => l.picks.filter((p) => p.category === category && stopIds.has(p.cityId));
  const uniq = <T,>(xs: T[]) => [...new Set(xs)];
  const fxSeen = new Map<string, FxNote>();
  for (const p of l.picks.filter((x) => stopIds.has(x.cityId))) if (p.fxRate !== null && p.fxDate !== null) fxSeen.set(`${p.fxRate}|${p.fxDate}`, { rate: p.fxRate, date: p.fxDate });
  const first = route.stops[0]?.cityId;
  const last = route.stops[route.stops.length - 1]?.cityId;
  const intlSources: PriceSource[] =
    mine.internationalTicket === "fare"
      ? (l.input.longHaulFares ?? []).filter((f) => f.outboundTo === first && f.returnFrom === last).map((f) => f.pricePerPerson.source)
      : l.input.legs.filter((g) => (g.from === HOME_ID && g.to === first) || (g.from === last && g.to === HOME_ID)).map((g) => g.pricePerPerson.source);
  return {
    id: route.id,
    labels,
    stops: route.stops.map((s) => ({
      cityId: s.cityId,
      name: l.nameOf(s.cityId),
      countryCode: l.countryOf(s.cityId),
      nights: s.nights,
      checkIn: s.checkIn,
      checkOut: s.checkOut,
    })),
    legs: route.intercityLegs.map((g) => ({
      fromName: l.nameOf(g.from),
      toName: l.nameOf(g.to),
      minutes: g.durationMinutes,
      mode: g.mode,
      source: g.pricePerPerson.source,
      estimated: estimated.has(`${g.from}\u0000${g.to}`),
      longTravelDay: flagged.has(`${g.from}\u0000${g.to}`) || g.durationMinutes > 480,
    })),
    startDate: route.startDate,
    endDate: route.endDate,
    totalNights: route.totalNights,
    travelMinutes: route.metrics.totalTravelMinutes,
    cost: {
      currency: cur,
      total: mine.total.amountMinor,
      international: mine.international.amountMinor,
      intercity: mine.intercity.amountMinor,
      lodging: mine.lodging.amountMinor,
      daily: mine.daily.amountMinor,
      range: {
        low: total - (mine.lodging.amountMinor - lodgingRange.low) - (mine.daily.amountMinor - dailyRange.low),
        high: total + (lodgingRange.high - mine.lodging.amountMinor) + (dailyRange.high - mine.daily.amountMinor),
      },
      lodgingRange,
      dailyRange,
    },
    partSources: {
      international: uniq(intlSources),
      intercity: uniq(route.intercityLegs.map((g) => g.pricePerPerson.source)),
      lodging: uniq(picked("lodging").map((p) => p.source)),
      daily: uniq(picked("daily_spend").map((p) => p.source)),
    },
    fx: [...fxSeen.values()],
    staleCities: uniq(l.picks.filter((p) => p.stale && stopIds.has(p.cityId)).map((p) => l.nameOf(p.cityId))),
    sources: l.hideSyntheticSource ? mine.priceSources.filter((x) => x !== "synthetic") : mine.priceSources,
    // From the viewer's own ceiling here, so the saved group result never needs a budget in it.
    budget: l.ceiling ? { overBudget: mine.total.amountMinor > l.ceiling.amountMinor, headroomMinor: l.ceiling.amountMinor - mine.total.amountMinor } : null,
    loveIt: l.loveIt.size > 0 ? { covered: route.stops.filter((s) => l.loveIt.has(s.cityId)).length, total: l.loveIt.size } : null,
    summary: [],
  };
}

function isEngineResult(v: unknown): v is RouteOptionsResult {
  if (!v || typeof v !== "object") return false;
  const r = v as { ok?: unknown; alternatives?: unknown; errors?: unknown };
  return r.ok === true ? Array.isArray(r.alternatives) : r.ok === false && Array.isArray(r.errors);
}

/**
 * The engine result for this viewer. A group-wide input is saved to `route_scenarios` by its
 * hash (which covers the quote and city-cost values used) and reused when the hash matches.
 * A viewer-specific input is computed live and never saved, so one member's `mine` price cannot
 * reach what another member reads.
 */
async function engineResultFor(store: Services, tripId: string, userId: string, l: Loaded): Promise<RouteOptionsResult> {
  if (l.sharedHash === null) return generateRouteOptions(l.engineInput);
  const saved = await store.findScenario(tripId, ENGINE_VERSION, l.sharedHash);
  if (saved && isEngineResult(saved.result)) return saved.result;
  const result = generateRouteOptions(l.engineInput);
  if (saved) return result; // unreadable saved row: serve a fresh run, leave the row alone
  try {
    await store.insertScenario({ tripId, engineVersion: ENGINE_VERSION, inputHash: l.sharedHash, input: l.engineInput, result, ok: result.ok, createdBy: userId });
  } catch (error) {
    // Saving is a cache: a failed write (a concurrent identical insert, a missing secret key,
    // a database hiccup) must not take the routes page down. The fresh result is still correct.
    if (!(error instanceof ServiceError && error.code === "conflict")) {
      console.error("route scenario save failed", { tripId, error: error instanceof Error ? error.message : "unknown" });
    }
  }
  return result;
}

function rejectionLines(r: RejectionSummary): RejectionLine[] {
  return (Object.entries(r) as [keyof RejectionSummary, number][]).filter(([, n]) => n > 0).map(([reason, count]) => ({ reason, count }));
}

export async function getRoutesView(store: Services, raw: unknown, now: Date = new Date()): Promise<RoutesPageView> {
  const { tripId } = parseInput(tripScopedInput, raw);
  const viewerId = await requireUser(store);
  await requireMember(store, tripId, viewerId);
  const workspace = await getTripWorkspaceView(store, { tripId });
  const loaded = await loadForViewer(store, tripId, viewerId, workspace, now);
  const chrome = chromeOf(workspace);
  if (!loaded.ok) return { chrome, availability: loaded.availability };
  const { loaded: l } = loaded;

  const snapshotQuotes = l.input.legs.length + (l.input.longHaulFares?.length ?? 0);
  if (snapshotQuotes === 0) return { chrome, availability: { state: "no_prices" } };

  const result = redactOptionsForViewer(await engineResultFor(store, tripId, viewerId, l), viewerId);
  if (!result.ok) {
    const err: EngineError | undefined = result.errors.find((e) => e.code === "no_feasible_route");
    if (!err) return { chrome, availability: { state: "setup", issues: result.errors.map((e) => e.message) } };
    return {
      chrome,
      availability: {
        state: "none",
        message: err.message,
        rejections: err.rejections ? rejectionLines(err.rejections) : [],
        dropOptions: (err.dropOptions ?? []).map((d) => ({
          cityId: d.cityId,
          name: l.nameOf(d.cityId),
          feasibleCount: d.feasibleCount,
          cheapestCost: d.cheapest?.travelerCosts.find((c) => c.travelerId === viewerId)?.total.amountMinor ?? null,
        })),
      },
    };
  }

  const plans = result.alternatives.map((a) => a.route);
  const views = result.alternatives.map((a) => routeView(a.route, a.labels, l, viewerId));
  views.forEach((v, i) => {
    const diff = i === 0 ? null : diffRoutes(plans[0]!, plans[i]!, viewerId);
    v.summary = routeSummary({ diff, nameOf: l.nameOf, currency: l.input.currency, loveIt: v.loveIt, travelMinutes: v.travelMinutes, costMinor: v.cost.total });
  });
  const lodgingIncluded = l.input.cityCosts.some((c) => c.lodgingPerPersonPerNight.source !== "synthetic");
  return {
    chrome,
    availability: { state: "ready", routes: views, lodgingIncluded, oldestQuoteAt: l.oldestQuoteAt, hasBudget: l.hasBudget, currency: l.input.currency },
  };
}

// ---------------------------------------------------------------- Lab

export interface LabCity {
  id: string;
  name: string;
  countryCode: string | null;
  minNights: number;
  maxNights: number | null;
  /** Fixed-event and must-visit cities cannot be removed. */
  required: boolean;
  requiredReason: string | null;
}

export interface LabSuggestion {
  id: string;
  label: string;
  edits: LabEdit[];
}

export interface LabPageView {
  chrome: PageChrome;
  state: "ready" | "unavailable";
  /** Why the Lab cannot open, when it cannot. */
  message: string | null;
  baseline: RouteView | null;
  cities: LabCity[];
  suggestions: LabSuggestion[];
  hasBudget: boolean;
  currency: string;
}

export type LabOutcome =
  | { ok: true; evaluation: RouteView; diff: RouteDiff; suggestions: LabSuggestion[]; note: string | null }
  | { ok: false; reasons: string[] };

interface LabContext {
  l: Loaded;
  baseline: RoutePlan;
  baselineLabels: AlternativeLabel[];
  workspace: TripWorkspaceView;
  viewerId: string;
}

async function loadLab(store: Services, tripId: string, routeId: string, now: Date): Promise<{ ctx: LabContext } | { unavailable: string; workspace: TripWorkspaceView }> {
  const viewerId = await requireUser(store);
  await requireMember(store, tripId, viewerId);
  const workspace = await getTripWorkspaceView(store, { tripId });
  const loaded = await loadForViewer(store, tripId, viewerId, workspace, now);
  if (!loaded.ok) return { unavailable: "Routes are not ready yet. Open Routes to see what is missing.", workspace };
  const result = await engineResultFor(store, tripId, viewerId, loaded.loaded);
  if (!result.ok) return { unavailable: "No route fits right now, so there is nothing to try changes on.", workspace };
  const hit = result.alternatives.find((a) => a.route.id === routeId);
  if (!hit) return { unavailable: "That route is no longer one of the options. Go back to Routes and pick one.", workspace };
  return { ctx: { l: loaded.loaded, baseline: hit.route, baselineLabels: hit.labels, workspace, viewerId } };
}

function labCities(l: Loaded): LabCity[] {
  const events = new Map<string, string>();
  for (const e of l.input.fixedEvents) events.set(e.cityId, e.label);
  const must = new Set(l.input.mustInclude ?? []);
  return l.input.cities.map((c) => {
    const event = events.get(c.id);
    const reason = event ? `Fixed: ${event}` : must.has(c.id) ? "Must-visit" : null;
    return { id: c.id, name: l.nameOf(c.id), countryCode: l.countryOf(c.id), minNights: c.minNights, maxNights: c.maxNights ?? null, required: reason !== null, requiredReason: reason };
  });
}

/** Only changes that the engine would accept right now, so every chip does something. */
function suggestAsks(l: Loaded, baseline: RoutePlan, stops: readonly StopSpec[]): LabSuggestion[] {
  const input = l.input;
  const inRoute = new Set(stops.map((s) => s.cityId));
  const must = new Set([...(input.mustInclude ?? []), ...input.fixedEvents.map((e) => e.cityId)]);
  const minOf = (id: string) => input.cities.find((c) => c.id === id)?.minNights ?? 1;
  const candidates: LabSuggestion[] = [];
  const push = (label: string, edits: LabEdit[]) => candidates.push({ id: `${label}`, label, edits });

  for (const s of stops) if (!must.has(s.cityId)) push(`Remove ${l.nameOf(s.cityId)}`, [{ type: "remove", cityId: s.cityId }]);
  [...stops]
    .filter((s) => s.nights > minOf(s.cityId))
    .sort((a, b) => b.nights - a.nights)
    .slice(0, 2)
    .forEach((s) => push(`Shorten ${l.nameOf(s.cityId)} by 1 night`, [{ type: "nights", cityId: s.cityId, nights: s.nights - 1 }]));
  for (let i = 0; i + 1 < stops.length && candidates.length < 14; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    push(`Swap ${l.nameOf(a.cityId)} and ${l.nameOf(b.cityId)}`, [{ type: "swap", cityId: a.cityId, withCityId: b.cityId }]);
  }
  for (const c of input.cities) if (!inRoute.has(c.id)) push(`Add ${l.nameOf(c.id)}`, [{ type: "add", cityId: c.id }]);

  const feasible = candidates.filter((c) => {
    const applied = applyLabEdits(input, stops, c.edits);
    return applied.ok && evaluateRoute(input, applied.stops, baseline).ok;
  });
  // Keep a mix: at most 3 removals, 2 shortenings, 2 swaps and 3 additions.
  const cap: Record<string, number> = { Remove: 3, Shorten: 2, Swap: 2, Add: 3 };
  const used: Record<string, number> = {};
  return feasible.filter((c) => {
    const kind = c.label.split(" ")[0]!;
    used[kind] = (used[kind] ?? 0) + 1;
    return used[kind]! <= (cap[kind] ?? 2);
  });
}

export async function getLabView(store: Services, raw: unknown, routeId: string, now: Date = new Date()): Promise<LabPageView> {
  const { tripId } = parseInput(tripScopedInput, raw);
  const found = await loadLab(store, tripId, routeId, now);
  if ("unavailable" in found) {
    return { chrome: chromeOf(found.workspace), state: "unavailable", message: found.unavailable, baseline: null, cities: [], suggestions: [], hasBudget: false, currency: found.workspace.trip.baseCurrency };
  }
  const { ctx } = found;
  const redacted = redactForViewer(ctx.baseline, ctx.viewerId);
  const stops = ctx.baseline.stops.map((s) => ({ cityId: s.cityId, nights: s.nights }));
  return {
    chrome: chromeOf(ctx.workspace),
    state: "ready",
    message: null,
    baseline: routeView(redacted, ctx.baselineLabels, ctx.l, ctx.viewerId),
    cities: labCities(ctx.l),
    suggestions: suggestAsks(ctx.l, ctx.baseline, stops),
    hasBudget: ctx.l.hasBudget,
    currency: ctx.l.input.currency,
  };
}

function outcome(ctx: LabContext, stops: readonly StopSpec[], edits: readonly LabEdit[] | null): LabOutcome {
  const evaluated = evaluateRoute(ctx.l.input, stops, ctx.baseline);
  if (!evaluated.ok) return { ok: false, reasons: evaluated.errors.map((e) => e.message) };
  const proposed = redactForViewer(evaluated.route, ctx.viewerId);
  const diff = diffRoutes(redactForViewer(ctx.baseline, ctx.viewerId), proposed, ctx.viewerId);
  return {
    ok: true,
    evaluation: routeView(proposed, [], ctx.l, ctx.viewerId),
    diff,
    suggestions: suggestAsks(ctx.l, ctx.baseline, stops),
    note: edits && edits.length > 0 ? labNote(edits, diff, ctx.l.nameOf, ctx.l.input.currency) : null,
  };
}

/**
 * Applies a batch of changes to the stops the traveler is editing, then prices the result against
 * the engine baseline. Every Lab change, typed or suggested, goes through here. Nothing is saved.
 */
export async function applyLabAsk(store: Services, raw: unknown, now: Date = new Date()): Promise<LabOutcome> {
  const input = parseInput(labAskInput, raw);
  const found = await loadLab(store, input.tripId, input.routeId, now);
  if ("unavailable" in found) throw new ServiceError("conflict", found.unavailable);
  const applied = applyLabEdits(found.ctx.l.input, input.stops, input.edits);
  if (!applied.ok) return { ok: false, reasons: applied.errors.map((e) => e.message) };
  return outcome(found.ctx, applied.stops, input.edits);
}
