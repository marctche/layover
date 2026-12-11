// Read models for the workspace screens. Each view is built from the caller's own session:
// other members' budgets are never loaded (only their coarse bands, through the band function),
// and nothing here carries a private amount for anyone but the caller.
import type { BudgetBand } from "@/domain/budget/bands";
import { countryName } from "@/domain/countries/countries";
import { nightsBetween } from "@/domain/dates/dates";
import type { RouteOptionsResult } from "@/domain";
import { requireMember, requireUser } from "./access";
import { ServiceError } from "./errors";
import { cityDetailInput, getTripInput, parseInput } from "./schemas";
import { pinnedDestinationIds, type Services } from "./workspace";
import type {
  AnswerZone,
  BudgetRow,
  CountryRow,
  FixedEventRow,
  MemberRow,
  PreferenceRow,
  Role,
  TripRow,
  TripStage,
} from "./store";

const isAccepted = (row: { status?: string }): boolean => row.status !== "suggested";

export const STAGE_LABELS: Record<TripStage, string> = {
  suggest_and_rate: "Suggest and rank",
  rank_cities: "Suggest and rank",
  compare_routes: "Compare routes",
  approved: "Approve plan",
};

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]!;
  const last = parts.length > 1 ? parts[parts.length - 1]! : "";
  return (first.slice(0, 1) + last.slice(0, 1)).toUpperCase();
}

const displayName = (m: { displayName: string }) => m.displayName.trim() || "Traveler";

// ---------------------------------------------------------------- App Home

export interface AppHomeCard {
  tripId: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
  nights: number | null;
  role: Role;
  stage: TripStage;
  stageLabel: string;
  departureAirport: string | null;
  countries: { code: string; name: string }[];
  members: { userId: string; initials: string }[];
  /** Accepted cities with catalog coordinates, for the map. No route lines are implied. */
  cities: { name: string; lat: number; lng: number }[];
}

export async function getAppHomeView(store: Services): Promise<{ cards: AppHomeCard[] }> {
  const userId = await requireUser(store);
  const trips = await store.listMyTrips(userId);
  const cards = await Promise.all(
    trips.map(async (t): Promise<AppHomeCard | null> => {
      const [trip, countries, members, destinations, constraints] = await Promise.all([
        store.getTrip(t.id),
        store.listCountries(t.id),
        store.listMembers(t.id),
        store.listDestinations(t.id),
        store.getTripConstraints(t.id),
      ]);
      if (!trip) return null;
      return {
        tripId: t.id,
        name: trip.name,
        startDate: trip.startDate,
        endDate: trip.endDate,
        nights: trip.startDate && trip.endDate ? nightsBetween(trip.startDate, trip.endDate) : null,
        role: t.role,
        stage: trip.stage,
        stageLabel: STAGE_LABELS[trip.stage],
        departureAirport: constraints?.departureAirport ?? null,
        countries: countries.filter(isAccepted).map((c) => ({ code: c.countryCode, name: countryName(c.countryCode) })),
        members: members.map((m) => ({ userId: m.userId, initials: initialsOf(displayName(m)) })),
        cities: destinations.flatMap((d) =>
          isAccepted(d) && d.lat != null && d.lng != null ? [{ name: d.name, lat: d.lat, lng: d.lng }] : [],
        ),
      };
    }),
  );
  return { cards: cards.filter((c): c is AppHomeCard => c !== null) };
}

// ---------------------------------------------------------------- Workspace

export interface Responder {
  userId: string;
  initials: string;
  name: string;
  zone: AnswerZone;
}

export interface CityCard {
  id: string;
  name: string;
  countryCode: string | null;
  status: "suggested" | "accepted";
  lat: number | null;
  lng: number | null;
  suggestedBy: string;
  suggestedByName: string;
  mustVisit: boolean;
  pinned: boolean;
  fixedEvents: { id: string; label: string; date: string; status: "suggested" | "accepted" }[];
  counts: Record<AnswerZone, number>;
  responders: Responder[];
  /** The caller's own open answer or board zone. */
  myZone: AnswerZone | null;
  myRank: number | null;
}

export interface CountryGroup {
  code: string;
  name: string;
  status: "suggested" | "accepted";
  suggestedByName: string;
  cities: CityCard[];
}

export interface NextStep {
  countryCode: string;
  countryName: string;
  kind: "rank";
  cityIds: string[];
  cityNames: string[];
  href: string;
}

export interface NotificationItem {
  kind: "rank" | "review";
  label: string;
  href: string;
}

export interface DayItem {
  date: string;
  kind: "event" | "transit";
  title: string;
  detail: string;
  cityId: string | null;
  /** Events are the group's own facts; transit comes from the latest saved route scenario. */
  source: "fixed_event" | "route_scenario";
}

export interface MemberCard {
  userId: string;
  name: string;
  initials: string;
  role: Role;
  /** Coarse band only. For the caller's own row the exact amount is in `myBudget`. */
  band: BudgetBand | null;
}

export interface TripWorkspaceView {
  trip: TripRow;
  viewerId: string;
  viewerRole: Role;
  stage: TripStage;
  stageLabel: string;
  departureAirport: string | null;
  nights: number | null;
  members: MemberCard[];
  myBudget: BudgetRow | null;
  countries: CountryGroup[];
  nextSteps: NextStep[];
  /** Everyone has ranked, so the group could compare routes. The coordinator still decides. */
  readyForRoutes: boolean;
  waitingOn: string[];
  /** Every member who ranks (not the coordinator) and whether they have finished. */
  voters: { name: string; ranked: boolean }[];
  /** Optional cities there are to rank (accepted, not pinned). */
  rankableCount: number;
  /** The viewer has saved a full ranking (true when there is nothing to rank). */
  viewerRanked: boolean;
  notifications: NotificationItem[];
  pendingRequests: { kind: "country" | "city" | "fixed_event"; id: string; label: string; byName: string }[];
  fixedEvents: { id: string; label: string; date: string; cityName: string; status: "suggested" | "accepted" }[];
  dayItems: DayItem[];
  /** Country stretches of the latest saved route, for the continuous lines under the dates. Empty until a route exists. */
  routeLines: { countryCode: string; countryName: string; startDate: string; endDate: string }[];
}

function nameOf(members: MemberRow[], id: string): string {
  const m = members.find((x) => x.userId === id);
  return m ? displayName(m) : "Traveler";
}

function buildCityCards(
  destinations: Awaited<ReturnType<Services["listDestinations"]>>,
  preferences: PreferenceRow[],
  members: MemberRow[],
  events: FixedEventRow[],
  constraints: { destinationId: string; mustInclude: boolean }[],
  viewerId: string,
): CityCard[] {
  const pinned = pinnedDestinationIds(constraints, events);
  // The coordinator never ranks, so their stored answers (from before that rule) are not shown or counted.
  const coordinators = new Set(members.filter((m) => m.role === "coordinator").map((m) => m.userId));
  return destinations.map((d): CityCard => {
    const answers = preferences.filter((p) => p.destinationId === d.id && p.zone && !coordinators.has(p.userId));
    const counts: Record<AnswerZone, number> = { love_it: 0, sure: 0, pass: 0 };
    const responders: Responder[] = [];
    for (const a of answers) {
      counts[a.zone as AnswerZone] += 1;
      const name = nameOf(members, a.userId);
      responders.push({ userId: a.userId, initials: initialsOf(name), name, zone: a.zone as AnswerZone });
    }
    const mine = answers.find((a) => a.userId === viewerId);
    return {
      id: d.id,
      name: d.name,
      countryCode: d.countryCode ?? null,
      status: isAccepted(d) ? "accepted" : "suggested",
      lat: d.lat ?? null,
      lng: d.lng ?? null,
      suggestedBy: d.suggestedBy,
      suggestedByName: nameOf(members, d.suggestedBy),
      mustVisit: constraints.some((c) => c.destinationId === d.id && c.mustInclude),
      pinned: pinned.has(d.id),
      fixedEvents: events
        .filter((e) => e.destinationId === d.id)
        .map((e) => ({ id: e.id, label: e.label, date: e.startDate, status: isAccepted(e) ? "accepted" : "suggested" })),
      counts,
      responders,
      myZone: (mine?.zone as AnswerZone | undefined) ?? null,
      myRank: mine?.rankOrder ?? null,
    };
  });
}

/** Dated legs from the cheapest alternative of the latest saved run, without any cost fields. */
function transitItems(result: unknown, nameById: Map<string, string>): DayItem[] {
  const r = result as RouteOptionsResult | null;
  if (!r || typeof r !== "object" || !("ok" in r) || !r.ok || r.alternatives.length === 0) return [];
  const route = r.alternatives[0]!.route;
  const items: DayItem[] = [];
  for (let i = 0; i < route.stops.length - 1; i++) {
    const from = route.stops[i]!;
    const to = route.stops[i + 1]!;
    const leg = route.intercityLegs.find((l) => l.from === from.cityId && l.to === to.cityId);
    items.push({
      date: from.checkOut,
      kind: "transit",
      title: `${nameById.get(from.cityId) ?? "Stop"} to ${nameById.get(to.cityId) ?? "Stop"}`,
      detail: leg ? `${leg.mode}, ${Math.round(leg.durationMinutes / 60)} h` : "Travel day",
      cityId: to.cityId,
      source: "route_scenario",
    });
  }
  return items;
}

/** Consecutive stops in one country merge into a single stretch. Stops with no country are skipped. */
function routeStretches(result: unknown, countryOf: Map<string, string | null>): TripWorkspaceView["routeLines"] {
  const r = result as RouteOptionsResult | null;
  if (!r || typeof r !== "object" || !("ok" in r) || !r.ok || r.alternatives.length === 0) return [];
  const lines: TripWorkspaceView["routeLines"] = [];
  for (const stop of r.alternatives[0]!.route.stops) {
    const code = countryOf.get(stop.cityId);
    if (!code) continue;
    const last = lines[lines.length - 1];
    if (last && last.countryCode === code) last.endDate = stop.checkOut;
    else lines.push({ countryCode: code, countryName: countryName(code), startDate: stop.checkIn, endDate: stop.checkOut });
  }
  return lines;
}

export async function getTripWorkspaceView(store: Services, raw: unknown): Promise<TripWorkspaceView> {
  const { tripId } = parseInput(getTripInput, raw);
  const viewerId = await requireUser(store);
  const viewerRole = await requireMember(store, tripId, viewerId);
  const trip = await store.getTrip(tripId);
  if (!trip) throw new ServiceError("not_found");

  const [members, destinations, preferences, countries, constraints, destConstraints, events, myBudget, bands, scenarios] =
    await Promise.all([
      store.listMembers(tripId),
      store.listDestinations(tripId),
      store.listPreferences(tripId),
      store.listCountries(tripId),
      store.getTripConstraints(tripId),
      store.listDestinationConstraints(tripId),
      store.listFixedEvents(tripId),
      // The caller's own budget only. The group sees bands from the band function below.
      store.getBudget(tripId, viewerId),
      store.getMemberBands(tripId),
      store.listScenarios(tripId),
    ]);

  const cities = buildCityCards(destinations, preferences, members, events, destConstraints, viewerId);
  const cityById = new Map(cities.map((c) => [c.id, c]));

  const codes = [...new Set([...countries.map((c) => c.countryCode), ...cities.flatMap((c) => (c.countryCode ? [c.countryCode] : []))])];
  const countryGroups: CountryGroup[] = codes.map((code) => {
    const row: CountryRow | undefined = countries.find((c) => c.countryCode === code);
    return {
      code,
      name: countryName(code),
      status: row ? (isAccepted(row) ? "accepted" : "suggested") : "accepted",
      suggestedByName: row ? nameOf(members, row.suggestedBy) : "",
      cities: cities.filter((c) => c.countryCode === code),
    };
  });
  // Cities from before countries existed sit in one trailing group so nothing disappears.
  const unsorted = cities.filter((c) => !c.countryCode);
  if (unsorted.length > 0) {
    countryGroups.push({ code: "", name: "Other cities", status: "accepted", suggestedByName: "", cities: unsorted });
  }

  // --- what is waiting on the caller
  const nextSteps: NextStep[] = [];
  const rankHref = `/trips/${tripId}/rank`;
  const unrankable = (c: CityCard) => c.status === "accepted" && !c.pinned;
  // Ranking is the one step for cities: a member's next step is every accepted, optional city they have not placed yet.
  if (trip.stage === "rank_cities" && viewerRole !== "coordinator") {
    for (const g of countryGroups) {
      const need = g.cities.filter((c) => unrankable(c) && c.myRank === null);
      if (need.length > 0) {
        nextSteps.push({
          countryCode: g.code,
          countryName: g.name,
          kind: "rank",
          cityIds: need.map((c) => c.id),
          cityNames: need.map((c) => c.name),
          href: rankHref,
        });
      }
    }
  }

  const pendingRequests: TripWorkspaceView["pendingRequests"] = [];
  for (const c of countries.filter((x) => !isAccepted(x))) {
    pendingRequests.push({ kind: "country", id: c.countryCode, label: countryName(c.countryCode), byName: nameOf(members, c.suggestedBy) });
  }
  for (const c of cities.filter((x) => x.status === "suggested")) {
    pendingRequests.push({ kind: "city", id: c.id, label: c.name, byName: c.suggestedByName });
  }
  for (const e of events.filter((x) => !isAccepted(x))) {
    const city = cityById.get(e.destinationId);
    pendingRequests.push({
      kind: "fixed_event",
      id: e.id,
      label: `${e.label} in ${city?.name ?? "a city"}, ${e.startDate}`,
      byName: e.suggestedBy ? nameOf(members, e.suggestedBy) : "A traveler",
    });
  }

  const notifications: NotificationItem[] = [];
  const rankCount = nextSteps.filter((s) => s.kind === "rank").reduce((n, s) => n + s.cityIds.length, 0);
  if (rankCount > 0) notifications.push({ kind: "rank", label: `${rankCount} ${rankCount === 1 ? "city" : "cities"} to rank`, href: rankHref });
  if (viewerRole === "coordinator" && pendingRequests.length > 0) {
    notifications.push({
      kind: "review",
      label: `${pendingRequests.length} ${pendingRequests.length === 1 ? "request" : "requests"} to review`,
      href: `/trips/${tripId}#requests`,
    });
  }

  // --- who has finished ranking
  const rankable = cities.filter(unrankable);
  const hasRanked = (userId: string) =>
    rankable.length > 0 &&
    rankable.every((c) => preferences.some((p) => p.userId === userId && p.destinationId === c.id && p.zone && p.rankOrder !== null));
  // Nobody waits on the coordinator: only members rank.
  const waitingOn = trip.stage === "rank_cities" ? members.filter((m) => m.role !== "coordinator" && !hasRanked(m.userId)).map(displayName) : [];
  const readyForRoutes = trip.stage === "rank_cities" && waitingOn.length === 0;

  // --- day view: accepted events plus transit from the latest successful saved run
  const nameById = new Map(cities.map((c) => [c.id, c.name]));
  const dayItems: DayItem[] = events
    .filter(isAccepted)
    .map((e): DayItem => ({
      date: e.startDate,
      kind: "event",
      title: e.label,
      detail: nameById.get(e.destinationId) ?? "",
      cityId: e.destinationId,
      source: "fixed_event",
    }));
  const latestOk = scenarios.filter((s) => s.ok).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  if (latestOk) dayItems.push(...transitItems(latestOk.result, nameById));
  dayItems.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === "transit" ? -1 : 1));

  return {
    trip,
    viewerId,
    viewerRole,
    stage: trip.stage,
    stageLabel: STAGE_LABELS[trip.stage],
    departureAirport: constraints?.departureAirport ?? null,
    nights: trip.startDate && trip.endDate ? nightsBetween(trip.startDate, trip.endDate) : null,
    members: members.map((m) => ({
      userId: m.userId,
      name: displayName(m),
      initials: initialsOf(displayName(m)),
      role: m.role,
      band: bands.find((b) => b.userId === m.userId)?.band ?? null,
    })),
    myBudget,
    countries: countryGroups,
    nextSteps,
    readyForRoutes,
    waitingOn,
    voters: members.filter((m) => m.role !== "coordinator").map((m) => ({ name: displayName(m), ranked: hasRanked(m.userId) })),
    rankableCount: rankable.length,
    viewerRanked: viewerRole === "coordinator" || rankable.length === 0 || hasRanked(viewerId),
    notifications,
    // Requests are listed for everyone (open collaboration); only the coordinator can act on them.
    pendingRequests,
    fixedEvents: events.map((e) => ({
      id: e.id,
      label: e.label,
      date: e.startDate,
      cityName: nameById.get(e.destinationId) ?? "",
      status: isAccepted(e) ? "accepted" : "suggested",
    })),
    dayItems,
    routeLines: latestOk ? routeStretches(latestOk.result, new Map(cities.map((c) => [c.id, c.countryCode]))) : [],
  };
}

// ---------------------------------------------------------------- Per-city page

export interface CityDetailView {
  tripId: string;
  tripName: string;
  viewerRole: Role;
  city: CityCard;
  countryName: string | null;
  /** Nights and cost impact exist only once a route scenario has been run. */
  routeImpact: { nights: number; included: boolean } | null;
}

export async function getCityDetailView(store: Services, raw: unknown): Promise<CityDetailView> {
  const { tripId, destinationId } = parseInput(cityDetailInput, raw);
  const view = await getTripWorkspaceView(store, { tripId });
  const city = view.countries.flatMap((g) => g.cities).find((c) => c.id === destinationId);
  if (!city) throw new ServiceError("not_found");

  const scenarios = await store.listScenarios(tripId);
  const latestOk = scenarios.filter((s) => s.ok).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  let routeImpact: CityDetailView["routeImpact"] = null;
  const r = latestOk?.result as RouteOptionsResult | undefined;
  if (r && r.ok && r.alternatives.length > 0) {
    const stop = r.alternatives[0]!.route.stops.find((s) => s.cityId === destinationId);
    routeImpact = { nights: stop?.nights ?? 0, included: Boolean(stop) };
  }
  return {
    tripId,
    tripName: view.trip.name,
    viewerRole: view.viewerRole,
    city,
    countryName: city.countryCode ? countryName(city.countryCode) : null,
    routeImpact,
  };
}
