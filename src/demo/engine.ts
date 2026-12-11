import { diffRoutes } from "@/domain/engine/diff";
import { generateRouteOptions } from "@/domain/engine/generate";
import { redactOptionsForViewer } from "@/domain/engine/redact";
import type { AlternativeLabel, RoutePlan } from "@/domain/engine/types";
import { routeSummary } from "@/domain/narrate";
import { money } from "@/domain/money/money";
import type { CityCosts, Leg, Quote, TripInput } from "@/domain/trip/types";
import type { RouteView, RoutesAvailability } from "@/server";
import {
  DEMO_CURRENCY,
  DEMO_END,
  DEMO_START,
  EVENT,
  MEMBERS,
  cityById,
  fixtureLegs,
  type MemberId,
} from "./fixture";
import { activeCities, boardOf, stageOf, waitingOn, type DemoState } from "./state";

// The real route engine, run on the synthetic fixture. Prices carry source "synthetic", which the
// pages label "Demo price". Only the viewer's own budget ceiling is attached, as in the live app.

const q = (dollars: number): Quote => ({ price: money(dollars * 100, DEMO_CURRENCY), source: "synthetic" });
const m = (dollars: number) => money(dollars * 100, DEMO_CURRENCY);

export function buildDemoInput(state: DemoState, viewerId: MemberId): TripInput {
  const CITIES = activeCities(state);
  const on = new Set(["home", ...CITIES.map((c) => c.id)]);
  const legs: Leg[] = fixtureLegs().filter((l) => on.has(l.from) && on.has(l.to)).map((l) => ({ from: l.from, to: l.to, mode: l.mode, durationMinutes: l.minutes, pricePerPerson: q(l.dollars) }));
  const cityCosts: CityCosts[] = CITIES.map((c) => ({
    cityId: c.id,
    lodgingPerPersonPerNight: q(c.lodging[1]),
    dailySpendPerPerson: q(c.daily[1]),
    lodgingRange: { low: m(c.lodging[0]), high: m(c.lodging[2]) },
    dailySpendRange: { low: m(c.daily[0]), high: m(c.daily[2]) },
  }));
  const viewer = MEMBERS.find((x) => x.id === viewerId)!;
  const boards = MEMBERS.filter((x) => !x.coordinator && boardOf(state, x.id)).map((x) => ({ travelerId: x.id, ...boardOf(state, x.id)! }));
  const input: TripInput = {
    currency: DEMO_CURRENCY,
    startDate: DEMO_START,
    endDate: DEMO_END,
    cities: CITIES.map((c) => ({ id: c.id, name: c.name, minNights: c.minNights, maxNights: c.maxNights, lat: c.lat, lng: c.lng })),
    travelers: MEMBERS.map((x) => ({ id: x.id, name: x.name, home: "home", ...(x.id === viewer.id ? { budgetCeiling: m(x.ceiling) } : {}) })),
    legs,
    cityCosts,
    fixedEvents: [{ id: EVENT.id, cityId: EVENT.cityId, startDate: EVENT.startDate, endDate: EVENT.endDate, label: EVENT.label }],
    mustInclude: CITIES.filter((c) => c.pinned && c.id !== EVENT.cityId).map((c) => c.id),
    accepted: CITIES.map((c) => c.id),
    preferences: [],
    ...(boards.length > 0 ? { preferenceBoards: boards } : {}),
  };
  return input;
}

export const PLAN_NAME = (id: string) => cityById(id)?.name ?? id;

export function routeView(route: RoutePlan, labels: AlternativeLabel[], input: TripInput, viewerId: MemberId): RouteView {
  const mine = route.travelerCosts.find((c) => c.travelerId === viewerId)!;
  const ceiling = input.travelers.find((t) => t.id === viewerId)?.budgetCeiling ?? null;
  const flagged = new Set((route.legFlags ?? []).filter((f) => f.flag === "long_travel_day").map((f) => `${f.from}\u0000${f.to}`));
  const estimated = new Set(route.metrics.estimatedLegs.map((e) => `${e.from}\u0000${e.to}`));
  const tier = (kind: "lodgingRange" | "dailySpendRange", mid: "lodgingPerPersonPerNight" | "dailySpendPerPerson") => {
    let low = 0;
    let high = 0;
    for (const s of route.stops) {
      const c = input.cityCosts.find((x) => x.cityId === s.cityId)!;
      const midMinor = c[mid].price.amountMinor;
      low += (c[kind]?.low.amountMinor ?? midMinor) * s.nights;
      high += (c[kind]?.high.amountMinor ?? midMinor) * s.nights;
    }
    return { low, high };
  };
  const lodgingRange = { ...tier("lodgingRange", "lodgingPerPersonPerNight"), typical: mine.lodging.amountMinor };
  const dailyRange = { ...tier("dailySpendRange", "dailySpendPerPerson"), typical: mine.daily.amountMinor };
  const total = mine.total.amountMinor;
  const board = input.preferenceBoards?.find((b) => b.travelerId === viewerId);
  const loveIt = new Set(board?.loveIt ?? []);
  const stopIds = new Set(route.stops.map((s) => s.cityId));
  return {
    id: route.id,
    labels,
    stops: route.stops.map((s) => ({ cityId: s.cityId, name: PLAN_NAME(s.cityId), countryCode: cityById(s.cityId)?.cc ?? null, nights: s.nights, checkIn: s.checkIn, checkOut: s.checkOut })),
    legs: route.intercityLegs.map((g) => ({
      fromName: PLAN_NAME(g.from),
      toName: PLAN_NAME(g.to),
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
      currency: mine.total.currency,
      total,
      international: mine.international.amountMinor,
      intercity: mine.intercity.amountMinor,
      lodging: mine.lodging.amountMinor,
      daily: mine.daily.amountMinor,
      range: {
        typical: total,
        low: total - (mine.lodging.amountMinor - lodgingRange.low) - (mine.daily.amountMinor - dailyRange.low),
        high: total + (lodgingRange.high - mine.lodging.amountMinor) + (dailyRange.high - mine.daily.amountMinor),
      },
      lodgingRange,
      dailyRange,
    },
    sources: ["synthetic"],
    partSources: { international: ["synthetic"], intercity: route.intercityLegs.length ? ["synthetic"] : [], lodging: ["synthetic"], daily: ["synthetic"] },
    fx: [],
    staleCities: [],
    budget: ceiling ? { overBudget: total > ceiling.amountMinor, headroomMinor: ceiling.amountMinor - total } : null,
    loveIt: loveIt.size > 0 ? { covered: [...stopIds].filter((id) => loveIt.has(id)).length, total: loveIt.size } : null,
    summary: [],
  };
}

export interface DemoRoutes {
  availability: RoutesAvailability;
  /** The engine's own plans, in the order shown. Empty unless ready. */
  plans: RoutePlan[];
  labels: AlternativeLabel[][];
  /** The input the engine ran on (the viewer's own ceiling only). Empty plans have none. */
  input: TripInput | null;
}

/** Routes for one viewer from the current state. Waits for rankings exactly as the live app does. */
export function computeDemoRoutes(state: DemoState, viewerId: MemberId): DemoRoutes {
  if (stageOf(state) === "rank_cities") {
    return { availability: { state: "waiting", waitingOn: waitingOn(state).map((id) => MEMBERS.find((x) => x.id === id)!.name) }, plans: [], labels: [], input: null };
  }
  const input = buildDemoInput(state, viewerId);
  const result = redactOptionsForViewer(generateRouteOptions(input), viewerId);
  if (!result.ok) {
    return { availability: { state: "setup", issues: result.errors.map((e) => e.message) }, plans: [], labels: [], input: null };
  }
  const plans = result.alternatives.map((x) => x.route);
  const views = result.alternatives.map((x) => routeView(x.route, x.labels, input, viewerId));
  views.forEach((v, i) => {
    const diff = i === 0 ? null : diffRoutes(plans[0]!, plans[i]!, viewerId);
    v.summary = routeSummary({ diff, nameOf: PLAN_NAME, currency: DEMO_CURRENCY, loveIt: v.loveIt, travelMinutes: v.travelMinutes, costMinor: v.cost.total });
  });
  return { availability: { state: "ready", routes: views, lodgingIncluded: true, oldestQuoteAt: null, hasBudget: true, currency: DEMO_CURRENCY }, plans, labels: result.alternatives.map((x) => x.labels), input };
}
