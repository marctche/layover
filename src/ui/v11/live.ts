import airportData from "@/data/airports.json";
import type { BudgetBand } from "@/domain/budget/bands";
import { findAirport, type Airport } from "@/domain/airports/search";
import { countryName } from "@/domain/countries/countries";
import type { AppHomeCard, TripWorkspaceView } from "@/server";
import { ISO_NUMERIC } from "./iso-numeric";

// Builds the objects the mockup scripts read from window.LAYOVER_LIVE. Shapes follow
// shared/trip-data.js (trip page) and home.js (home page). Only the viewer's own identity is
// marked. The trip page shows no budgets, so no amount is included for anyone, the viewer
// included; other members carry at most their coarse band.

const AIRPORTS = airportData as Airport[];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HUES = [25, 250, 165, 80, 330, 200, 120, 290];

type Answer = "love" | "sure" | "pass";
const ANSWER: Record<string, Answer> = { love_it: "love", sure: "sure", pass: "pass" };

function shortDate(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${MONTHS[Number(m) - 1]} ${Number(d)}`;
}

function airportInfo(code: string | null): { code: string; city: string; lng: number; lat: number } | null {
  if (!code) return null;
  const a = findAirport(AIRPORTS, code);
  return a ? { code: a.iata, city: a.city, lng: a.lng, lat: a.lat } : { code, city: code, lng: 0, lat: 0 };
}

/** The stored name is "Tokyo, Japan"; the mockup shows the bare city name. */
function bareName(full: string, countryCode: string | null): string {
  const suffix = countryCode ? `, ${countryName(countryCode)}` : "";
  if (suffix && full.endsWith(suffix)) return full.slice(0, -suffix.length);
  const at = full.indexOf(", ");
  return at > 0 ? full.slice(0, at) : full;
}

/** The code the mockup shows beside a city and keys it by, so it is unique per trip: the city's own airport code when the catalog has one, else three letters of its name. */
function cityCodes(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const airport = AIRPORTS.find((a) => a.city === name);
    const base = airport?.iata ?? (name.normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase() + "XXX").slice(0, 3);
    let code = base;
    for (let i = 2; used.has(code); i++) code = `${base.slice(0, 2)}${i}`;
    used.add(code);
    return code;
  });
}

export interface LiveTrip {
  tripId: string;
  name: string;
  stage: string;
  stageLabel: string;
  start: string | null;
  end: string | null;
  year: number | null;
  nights: number | null;
  startISO: string | null;
  endISO: string | null;
  origin: { code: string; city: string; lng: number; lat: number } | null;
  viewer: string;
  viewerRole: string;
  viewerName: string;
  coordinatorName: string;
  people: { id: string; name: string; coordinator?: boolean; home: string; homeCity: string; hue: number; band: BudgetBand | null }[];
  countries: { cc: string; name: string; num: number | null; cities: string[] }[];
  cities: Record<
    string,
    {
      code: string;
      destId: string;
      name: string;
      cc: string;
      lng: number;
      lat: number;
      state: "must" | "accepted" | "fixed" | "suggested";
      by: string;
      answers: Record<string, Answer>;
      event?: { what: string; date: string; label: string; by: string };
    }
  >;
  order: string[];
  notifications: { who: string; text: string; city: string; when: string; unread: boolean }[];
  otherTrips: { name: string; when: string; href: string }[];
  routeLines: { cc: string; name: string; startISO: string; endISO: string }[];
  days: { date: string; kind: string; title: string; detail: string }[];
  fixedEvents: { label: string; date: string; cityCode: string }[];
  /** Members who have not finished ranking; empty outside the Rank stage. */
  waitingOn: string[];
  /** Optional cities there are to rank. */
  rankableCount: number;
  /** The viewer has saved their own ranking (always true for the coordinator, who never ranks). */
  viewerRanked: boolean;
  /** Codes of the accepted, optional cities the viewer has not placed yet. Empty for the coordinator and outside ranking. */
  toRank: string[];
}

export function buildLiveTrip(
  view: TripWorkspaceView,
  trips: { id: string; name: string; startDate: string | null; endDate: string | null }[],
  displayName: string,
): { live: LiveTrip } {
  const home = airportInfo(view.departureAirport);
  const people = view.members.map((m, i) => ({
    id: m.userId,
    name: m.name,
    ...(m.role === "coordinator" ? { coordinator: true } : {}),
    home: home?.code ?? "",
    homeCity: home?.city ?? "",
    hue: HUES[i % HUES.length]!,
    band: m.userId === view.viewerId ? null : m.band,
  }));

  const flat = view.countries.flatMap((g) => g.cities.map((c) => ({ c, g })));
  const bare = flat.map((x) => bareName(x.c.name, x.c.countryCode));
  const codes = cityCodes(bare);
  const codeById = new Map(flat.map((x, i) => [x.c.id, codes[i]!]));

  const cities: LiveTrip["cities"] = {};
  const order: string[] = [];
  flat.forEach(({ c, g }, i) => {
    const code = codes[i]!;
    const acceptedEvent = c.fixedEvents.find((e) => e.status === "accepted");
    const answers: Record<string, Answer> = {};
    for (const r of c.responders) answers[r.userId] = ANSWER[r.zone]!;
    cities[code] = {
      code,
      destId: c.id,
      name: bare[i]!,
      cc: g.code,
      lng: c.lng ?? 0,
      lat: c.lat ?? 0,
      state: c.status === "suggested" ? "suggested" : acceptedEvent ? "fixed" : c.mustVisit ? "must" : "accepted",
      by: c.suggestedBy,
      answers,
      ...(acceptedEvent ? { event: { what: acceptedEvent.label, date: acceptedEvent.date, label: shortDate(acceptedEvent.date), by: view.members.find((m) => m.role === "coordinator")?.userId ?? c.suggestedBy } } : {}),
    };
    order.push(code);
  });

  const coordinator = view.members.find((m) => m.role === "coordinator");
  const live: LiveTrip = {
    tripId: view.trip.id,
    name: view.trip.name,
    stage: view.stage,
    stageLabel: view.stageLabel,
    start: view.trip.startDate ? shortDate(view.trip.startDate) : null,
    end: view.trip.endDate ? shortDate(view.trip.endDate) : null,
    year: view.trip.endDate ? Number(view.trip.endDate.slice(0, 4)) : null,
    nights: view.nights,
    startISO: view.trip.startDate,
    endISO: view.trip.endDate,
    origin: home,
    viewer: view.viewerId,
    viewerRole: view.viewerRole,
    viewerName: displayName,
    coordinatorName: coordinator?.name ?? "The coordinator",
    people,
    countries: view.countries
      .filter((g) => g.code && g.cities.length > 0)
      .map((g) => ({ cc: g.code, name: g.name, num: ISO_NUMERIC[g.code] ?? null, cities: g.cities.map((c) => codeById.get(c.id)!) })),
    cities,
    order,
    notifications: view.notifications.map((n) => ({ who: view.viewerId, text: n.label, city: "", when: "", unread: true })),
    otherTrips: trips
      .filter((t) => t.id !== view.trip.id)
      .map((t) => ({ href: `/trips/${encodeURIComponent(t.id)}`, name: t.name, when: t.startDate && t.endDate ? `${shortDate(t.startDate)} to ${shortDate(t.endDate)}, ${t.endDate.slice(0, 4)}` : "Dates open"})),
    routeLines: view.routeLines.map((l) => ({ cc: l.countryCode, name: l.countryName, startISO: l.startDate, endISO: l.endDate })),
    days: view.dayItems.map((d) => ({ date: d.date, kind: d.kind, title: d.title, detail: d.detail })),
    fixedEvents: view.fixedEvents
      .filter((e) => e.status === "accepted")
      .flatMap((e) => {
        const at = flat.findIndex((x) => x.c.name === e.cityName);
        return at >= 0 ? [{ label: e.label, date: e.date, cityCode: codes[at]! }] : [];
      }),
    waitingOn: view.waitingOn,
    rankableCount: view.rankableCount,
    viewerRanked: view.viewerRanked,
    toRank: view.nextSteps.filter((n) => n.kind === "rank").flatMap((n) => n.cityIds.map((id) => codeById.get(id)!)),
  };
  return { live };
}

// ---------------------------------------------------------------- Rank

/**
 * While ranking is open a member reaches Routes only after saving their own ranking. The
 * coordinator never ranks, so they are never held back (viewerRanked is true for them). Lab has no
 * such gate: it is open to every member at every stage.
 */
export function needsRankFirst(view: Pick<TripWorkspaceView, "stage" | "viewerRanked">): boolean {
  return view.stage === "rank_cities" && !view.viewerRanked;
}

/** Ranking exists only in the rank stage: no Rank page, buttons or links before it (never) or after it. */
export function rankIsOpen(stage: string): boolean {
  return stage === "rank_cities";
}

export interface LiveRank {
  /** Ranking is open from the Rank stage until approval. */
  open: boolean;
  stage: string;
  isCoordinator: boolean;
  /** Must-visit and fixed-event cities, in every route and never ranked. */
  pinned: string[];
  /** The viewer's saved board as city codes. Cities the viewer has not placed are in `unplaced`. */
  board: { love: string[]; sure: string[]; pass: string[] };
  unplaced: string[];
  /** Members who have not ranked every optional city yet. */
  waitingOn: string[];
  /** Who ranks and who has finished, for the coordinator's read-only view. */
  voters: { name: string; ranked: boolean }[];
  readyForRoutes: boolean;
  /** The viewer has saved their own ranking. */
  viewerRanked: boolean;
}

const ZONE_KEY: Record<string, "love" | "sure" | "pass"> = { love_it: "love", sure: "sure", pass: "pass" };

export function buildLiveRank(view: TripWorkspaceView, live: LiveTrip): LiveRank {
  const codeById = new Map(Object.values(live.cities).map((c) => [c.destId, c.code]));
  const cards = view.countries.flatMap((g) => g.cities).filter((c) => c.status === "accepted");
  const board: LiveRank["board"] = { love: [], sure: [], pass: [] };
  const unplaced: string[] = [];
  const optional = cards.filter((c) => !c.pinned);
  // Ranked cities first by saved position, then answered-but-unranked ones in the order they appear.
  // A city the viewer has not answered is unplaced: it waits in the New list until they choose a zone.
  const sorted = [...optional].sort((a, b) => (a.myRank ?? Infinity) - (b.myRank ?? Infinity));
  for (const c of sorted) {
    const zone = c.myZone ? ZONE_KEY[c.myZone] : undefined;
    if (zone) board[zone].push(codeById.get(c.id)!);
    else unplaced.push(codeById.get(c.id)!);
  }
  return {
    open: view.stage === "rank_cities" && view.viewerRole !== "coordinator",
    stage: view.stage,
    isCoordinator: view.viewerRole === "coordinator",
    pinned: cards.filter((c) => c.pinned).map((c) => codeById.get(c.id)!),
    board,
    unplaced,
    waitingOn: view.waitingOn,
    voters: view.voters,
    readyForRoutes: view.readyForRoutes,
    viewerRanked: view.viewerRanked,
  };
}

// ---------------------------------------------------------------- Home

export interface LiveHomeTrip {
  id: string;
  title: string;
  href: string;
  ctaLabel: string;
  dates: string;
  length: string;
  origin: string;
  stamps: string[];
  members: { name: string; hue: number }[];
  stage: string;
  stepCode: string;
  action: string | null;
  countryIds: number[];
  anchor: [number, number] | null;
}

const STEP: Record<string, number> = { suggest_and_rate: 1, rank_cities: 1, compare_routes: 2, approved: 3 };

export function buildLiveHome(cards: AppHomeCard[], displayName: string): { trips: LiveHomeTrip[]; viewerName: string } {
  const trips = cards.map((c): LiveHomeTrip => {
    const step = STEP[c.stage] ?? 1;
    const dates =
      c.startDate && c.endDate ? `${shortDate(c.startDate)} to ${shortDate(c.endDate)}, ${c.endDate.slice(0, 4)}` : "Dates open";
    const first = c.cities[0];
    return {
      id: c.tripId,
      title: c.name,
      href: `/trips/${encodeURIComponent(c.tripId)}`,
      ctaLabel: "Open trip",
      dates,
      length: c.nights !== null ? `${c.nights} ${c.nights === 1 ? "night" : "nights"}` : "Flexible length",
      origin: c.departureAirport ?? "",
      stamps: c.countries.map((x) => x.code),
      members: c.members.map((m, i) => ({ name: m.initials, hue: HUES[i % HUES.length]! })),
      stage: `Step ${step} of 3: ${c.stageLabel}`,
      stepCode: `${step} / 3`,
      action: null,
      countryIds: c.countries.flatMap((x) => (ISO_NUMERIC[x.code] ? [ISO_NUMERIC[x.code]!] : [])),
      anchor: first ? [first.lng, first.lat] : null,
    };
  });
  return { trips, viewerName: displayName };
}
