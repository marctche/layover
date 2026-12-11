import { bandForAmount } from "@/domain/budget/bands";
import { formatDuration } from "@/domain/format";
import type { RoutePlan } from "@/domain/engine/types";
import type { PageUrls } from "@/ui/v11/page";
import { ISO_NUMERIC } from "@/ui/v11/iso-numeric";
import { buildLiveRoutes, headlineCost, type LiveRoutes } from "@/ui/v11/live-routes";
import type { LiveHomeTrip, LiveRank, LiveTrip } from "@/ui/v11/live";
import { computeDemoRoutes } from "./engine";
import {
  DEMO_CURRENCY,
  DEMO_END,
  DEMO_START,
  DEMO_TRIP_ID,
  DEMO_TRIP_NAME,
  EVENT,
  HOME_CITY,
  HOME_CODE,
  HOME_LAT,
  HOME_LNG,
  MEMBERS,
  cityById,
  type MemberId,
} from "./fixture";
import { activeCities, boardOf, cityStatus, groupOrder, rankableIds, shownCities, stageOf, unplaced, waitingOn, allRanked, type DemoState } from "./state";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

export const DEMO_URLS: PageUrls & { cityBase: string } = {
  home: "/demo/home",
  setup: "/demo/setup",
  trip: "/demo",
  cities: "/demo#cities",
  rank: "/demo/rank",
  pricing: "/demo",
  routes: "/demo/routes",
  lab: "/demo/lab?route=",
  cityBase: "/demo/cities/",
};

const codeOf = (id: string) => cityById(id)!.code;
const member = (id: MemberId) => MEMBERS.find((m) => m.id === id)!;

/** What the cities list shows: the fixture order until everyone has ranked, then the group's order. */
export function displayOrder(state: DemoState): string[] {
  const base = allRanked(state) ? groupOrder(state) : activeCities(state).map((c) => c.id);
  return [...base, ...shownCities(state).filter((c) => cityStatus(state, c) === "suggested").map((c) => c.id)];
}

export interface DemoPayload {
  trip: LiveTrip;
  rank: LiveRank;
  routes: LiveRoutes;
  plans: RoutePlan[];
}

export function buildDemoPayload(state: DemoState, viewerId: MemberId): DemoPayload {
  const viewer = member(viewerId);
  const stage = stageOf(state);
  const coordinator = MEMBERS.find((m) => m.coordinator)!;
  const waiting = stage === "rank_cities" ? waitingOn(state).map((id) => member(id).name) : [];
  const rankedByViewer = viewer.coordinator || unplaced(state, viewerId).length === 0;

  const zoneOf = (who: MemberId, cityId: string): "love" | "sure" | "pass" | null => {
    const b = boardOf(state, who);
    if (!b) return null;
    return b.loveIt.includes(cityId) ? "love" : b.sure.includes(cityId) ? "sure" : b.pass.includes(cityId) ? "pass" : null;
  };

  const cities: LiveTrip["cities"] = {};
  for (const c of shownCities(state)) {
    const suggested = cityStatus(state, c) === "suggested";
    const answers: Record<string, "love" | "sure" | "pass"> = {};
    for (const m of MEMBERS) {
      if (m.coordinator) continue;
      const z = suggested ? null : zoneOf(m.id, c.id);
      if (z) answers[m.id] = z;
    }
    const isEvent = c.id === EVENT.cityId;
    cities[c.code] = {
      code: c.code,
      destId: c.id,
      name: c.name,
      cc: c.cc,
      lng: c.lng,
      lat: c.lat,
      state: suggested ? "suggested" : isEvent ? "fixed" : c.pinned ? "must" : "accepted",
      by: suggested ? c.proposedBy! : coordinator.id,
      answers,
      ...(isEvent ? { event: { what: EVENT.label, date: EVENT.startDate, label: shortDate(EVENT.startDate), by: coordinator.id } } : {}),
    };
  }
  const order = displayOrder(state).map(codeOf);

  const countries: LiveTrip["countries"] = [];
  for (const id of displayOrder(state)) {
    const c = cityById(id)!;
    const hit = countries.find((g) => g.cc === c.cc);
    if (hit) hit.cities.push(c.code);
    else countries.push({ cc: c.cc, name: c.country, num: ISO_NUMERIC[c.cc] ?? null, cities: [c.code] });
  }

  // Routes for the viewer, from the engine. The first route also draws the trip page's calendar bands.
  const computed = computeDemoRoutes(state, viewerId);
  const view = {
    chrome: { tripId: DEMO_TRIP_ID, tripName: DEMO_TRIP_NAME, viewerRole: viewer.coordinator ? ("coordinator" as const) : ("member" as const), stage, startDate: DEMO_START, endDate: DEMO_END, currency: DEMO_CURRENCY, notifications: [] },
    availability: computed.availability,
  };
  const stub = { cities } as unknown as LiveTrip;
  const routes = buildLiveRoutes(view, stub, []);
  const top = computed.plans[0];

  const routeLines: LiveTrip["routeLines"] = [];
  const days: LiveTrip["days"] = [{ date: EVENT.startDate, kind: "event", title: EVENT.label, detail: "Hong Kong" }];
  if (top) {
    for (const s of top.stops) {
      const c = cityById(s.cityId)!;
      const last = routeLines[routeLines.length - 1];
      if (last && last.cc === c.cc) last.endISO = s.checkOut;
      else routeLines.push({ cc: c.cc, name: c.country, startISO: s.checkIn, endISO: s.checkOut });
    }
    top.intercityLegs.forEach((leg, i) => {
      days.push({ date: top.stops[i + 1]!.checkIn, kind: "transit", title: `${cityById(leg.from)!.name} to ${cityById(leg.to)!.name}`, detail: `${leg.mode}, ${formatDuration(leg.durationMinutes)}` });
    });
    days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === "transit" ? -1 : 1));
  }

  const trip: LiveTrip = {
    tripId: DEMO_TRIP_ID,
    name: DEMO_TRIP_NAME,
    stage,
    stageLabel: stage === "rank_cities" ? "Suggest and rank" : "Compare routes",
    start: shortDate(DEMO_START),
    end: shortDate(DEMO_END),
    year: Number(DEMO_END.slice(0, 4)),
    nights: Math.round((Date.parse(DEMO_END) - Date.parse(DEMO_START)) / 86_400_000),
    startISO: DEMO_START,
    endISO: DEMO_END,
    origin: { code: HOME_CODE, city: HOME_CITY, lng: HOME_LNG, lat: HOME_LAT },
    viewer: viewerId,
    viewerRole: viewer.coordinator ? "coordinator" : "member",
    viewerName: viewer.name,
    coordinatorName: coordinator.name,
    people: MEMBERS.map((m) => ({ id: m.id, name: m.name, ...(m.coordinator ? { coordinator: true } : {}), home: HOME_CODE, homeCity: HOME_CITY, hue: m.hue, band: m.id === viewerId ? null : bandForAmount(m.ceiling * 100, DEMO_CURRENCY) })),
    countries,
    cities,
    order,
    notifications: [],
    otherTrips: [],
    routeLines,
    days,
    fixedEvents: [{ label: EVENT.label, date: EVENT.startDate, cityCode: codeOf(EVENT.cityId) }],
    waitingOn: waiting,
    rankableCount: rankableIds(state).length,
    viewerRanked: rankedByViewer,
    toRank: stage === "rank_cities" && !viewer.coordinator ? unplaced(state, viewerId).map(codeOf) : [],
  };

  const board = state.boards[viewerId];
  const placed = (ids: string[]) => ids.filter((id) => rankableIds(state).includes(id)).map(codeOf);
  const rank: LiveRank = {
    open: stage === "rank_cities" && !viewer.coordinator,
    stage,
    isCoordinator: viewer.coordinator,
    pinned: activeCities(state).filter((c) => c.pinned).map((c) => c.code),
    board: { love: placed(board?.loveIt ?? []), sure: placed(board?.sure ?? []), pass: placed(board?.pass ?? []) },
    unplaced: unplaced(state, viewerId).map(codeOf),
    waitingOn: waiting,
    voters: MEMBERS.filter((m) => !m.coordinator).map((m) => ({ name: m.name, ranked: unplaced(state, m.id).length === 0 })),
    readyForRoutes: stage === "rank_cities" && waiting.length === 0,
    viewerRanked: rankedByViewer,
  };

  return { trip, rank, routes, plans: computed.plans };
}

export { headlineCost };

/** The trips home: the demo trip, which opens, and two sample trips that only show the page is not empty. */
export function buildDemoHome(state: DemoState): { trips: LiveHomeTrip[]; viewerName: string } {
  const stage = stageOf(state);
  const step = stage === "rank_cities" ? 1 : 2;
  const codes: string[] = [];
  for (const id of displayOrder(state)) {
    const c = cityById(id)!;
    if (cityStatus(state, c) === "in" && !codes.includes(c.cc)) codes.push(c.cc);
  }
  const first = cityById("tokyo")!;
  const nights = Math.round((Date.parse(DEMO_END) - Date.parse(DEMO_START)) / 86_400_000);
  const asia: LiveHomeTrip = {
    id: DEMO_TRIP_ID,
    title: DEMO_TRIP_NAME,
    href: "/demo",
    ctaLabel: "Open trip",
    dates: `${shortDate(DEMO_START)} to ${shortDate(DEMO_END)}, ${DEMO_END.slice(0, 4)}`,
    length: `${nights} nights`,
    origin: HOME_CODE,
    stamps: codes,
    members: MEMBERS.map((m) => ({ name: m.name.charAt(0), hue: m.hue })),
    stage: `Step ${step} of 3: ${stage === "rank_cities" ? "Suggest and rank" : "Compare routes"}`,
    stepCode: `${step} / 3`,
    action: null,
    countryIds: codes.flatMap((cc) => (ISO_NUMERIC[cc] ? [ISO_NUMERIC[cc]!] : [])),
    anchor: [first.lng, first.lat],
  };
  const sample = (id: string, title: string, dates: string, length: string, stamps: string[], members: [string, number][], anchor: [number, number]): LiveHomeTrip => ({
    id, title: `${title} (sample)`, href: `#sample-${id}`, ctaLabel: "Sample trip", dates, length, origin: HOME_CODE, stamps,
    members: members.map(([name, hue]) => ({ name, hue })), stage: "Step 3 of 3: Approved", stepCode: "3 / 3", action: null,
    countryIds: stamps.flatMap((cc) => (ISO_NUMERIC[cc] ? [ISO_NUMERIC[cc]!] : [])), anchor,
  });
  return {
    trips: [
      asia,
      sample("lisbon", "Lisbon and Porto", "Sep 12 to Sep 20, 2026", "8 nights", ["PT"], [["J", 25], ["A", 250]], [-9.14, 38.72]),
      sample("montreal", "Montréal weekend", "Jun 5 to Jun 8, 2026", "3 nights", ["CA"], [["J", 25], ["S", 165], ["C", 80]], [-73.57, 45.5]),
    ],
    viewerName: member(state.who).name,
  };
}
