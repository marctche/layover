// Workspace v1 services: countries-first setup, the suggestion lifecycle (members suggest, the
// coordinator accepts), open answers, the ranking board and the planning stage. Business rules
// live here; the database enforces the same ones through row-level security and triggers.
import { findAirport, type Airport } from "@/domain/airports/search";
import { formatCity } from "@/domain/cities/search";
import { countryCodeOfCity, countryName, findCatalogCity, isCountryCode } from "@/domain/countries/countries";
import { nightsBetween } from "@/domain/dates/dates";
import { MAX_CANDIDATE_CITIES, MAX_TRIP_NIGHTS } from "@/domain/engine/validate";
import airports from "@/data/airports.json";
import { requireCoordinator, requireMember, requireUser } from "./access";
import { ServiceError } from "./errors";
import { createTrip } from "./trips";
import {
  advanceTripStageInput,
  createTripSetupInput,
  parseInput,
  proposeFixedEventInput,
  reviewSuggestionInput,
  saveMyRankingInput,
  setCityAnswerInput,
  suggestCityInput,
  suggestCountryInput,
} from "./schemas";
import type { PricingStore } from "./pricing-store";
import type { DestinationRow, FixedEventRow, PlanningStore, Store, TripStage, WorkspaceStore } from "./store";

/** `listCityCosts` carries the stored lodging and daily-spend prices the engine input reads. */
export type Services = Store & PlanningStore & WorkspaceStore & Pick<PricingStore, "listCityCosts">;

const AIRPORTS = airports as Airport[];

const isAccepted = (row: { status?: string }): boolean => row.status !== "suggested";

/** Accepted cities the coordinator fixed in place: must-visit or holding an accepted fixed event. */
export function pinnedDestinationIds(
  constraints: { destinationId: string; mustInclude: boolean }[],
  events: FixedEventRow[],
): Set<string> {
  const pinned = new Set<string>();
  for (const c of constraints) if (c.mustInclude) pinned.add(c.destinationId);
  for (const e of events) if (isAccepted(e)) pinned.add(e.destinationId);
  return pinned;
}

function autoName(codes: string[]): string {
  const names = codes.map(countryName);
  if (names.length === 1) return `${names[0]} trip`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Creates a trip from the three setup stages in one service call: countries and the cities inside
 * them (catalog only, so coordinates and country come from our data), outer dates, currency and
 * the departure airport. The caller becomes the coordinator through the database function.
 * The steps are separate writes: a failure after the trip row leaves a trip with fewer cities
 * that the coordinator can finish from the workspace.
 */
export async function createTripSetup(store: Services, raw: unknown): Promise<{ tripId: string }> {
  const input = parseInput(createTripSetupInput, raw);
  const userId = await requireUser(store);

  const nights = nightsBetween(input.startDate, input.endDate);
  if (nights < 1 || nights > MAX_TRIP_NIGHTS) {
    throw new ServiceError("invalid_input", `A trip must be 1 to ${MAX_TRIP_NIGHTS} nights; these dates give ${nights}.`);
  }
  if (!findAirport(AIRPORTS, input.departureAirport)) {
    throw new ServiceError("invalid_input", "Choose an airport from the list.");
  }

  const seenCountries = new Set<string>();
  const seenCities = new Set<string>();
  const cities: {
    catalogId: string;
    mustVisit: boolean;
    events: { label: string; date: string }[];
    countryCode: string;
  }[] = [];
  for (const country of input.countries) {
    if (!isCountryCode(country.code)) throw new ServiceError("invalid_input", "Choose a country from the list.");
    if (seenCountries.has(country.code)) throw new ServiceError("invalid_input", "A country can be picked once.");
    seenCountries.add(country.code);
    for (const city of country.cities) {
      const hit = findCatalogCity(city.catalogId);
      if (!hit || countryCodeOfCity(hit) !== country.code) {
        throw new ServiceError("invalid_input", "Choose cities from inside the countries you picked.");
      }
      if (seenCities.has(city.catalogId)) throw new ServiceError("invalid_input", "A city can be picked once.");
      seenCities.add(city.catalogId);
      for (const e of city.events) {
        if (e.date < input.startDate || e.date >= input.endDate) {
          throw new ServiceError("invalid_input", `"${e.label}" falls outside the trip dates.`);
        }
      }
      cities.push({ ...city, countryCode: country.code });
    }
  }
  if (cities.length === 0) throw new ServiceError("invalid_input", "Pick at least one city.");
  if (cities.length > MAX_CANDIDATE_CITIES) {
    throw new ServiceError("invalid_input", `Routes can compare at most ${MAX_CANDIDATE_CITIES} cities.`);
  }

  const { tripId } = await createTrip(store, {
    name: input.name?.trim() || autoName([...seenCountries]),
    startDate: input.startDate,
    endDate: input.endDate,
    baseCurrency: input.baseCurrency,
  });
  await store.upsertTripConstraints(tripId, {
    departureAirport: input.departureAirport,
    startDestinationId: null,
    endDestinationId: null,
    earliestStart: null,
    latestEnd: null,
    minNights: null,
    maxNights: null,
  });
  for (const code of seenCountries) {
    await store.insertCountry({ tripId, countryCode: code, status: "accepted", suggestedBy: userId });
  }
  for (const c of cities) {
    const hit = findCatalogCity(c.catalogId)!;
    const row = await store.insertDestination({
      tripId,
      name: formatCity(hit),
      suggestedBy: userId,
      lat: hit.lat,
      lng: hit.lng,
      countryCode: c.countryCode,
      status: "accepted",
    });
    if (c.mustVisit) {
      await store.upsertDestinationConstraint(tripId, {
        destinationId: row.id,
        minNights: 1,
        maxNights: null,
        mustInclude: true,
        lockPosition: null,
      });
    }
    for (const e of c.events) {
      await store.insertFixedEvent(tripId, {
        destinationId: row.id,
        label: e.label,
        startDate: e.date,
        endDate: e.date,
        status: "accepted",
        suggestedBy: userId,
      });
    }
  }
  // Ranking is open from the start (the stored default 'suggest_and_rate' reads as rank_cities).
  // A group that already knows where it is going skips voting and opens at Compare routes.
  if (input.skipVoting) await store.setTripStage(tripId, "compare_routes");
  return { tripId };
}

function assertCapRoom(count: number): void {
  if (count >= MAX_CANDIDATE_CITIES) {
    throw new ServiceError(
      "conflict",
      `Routes can compare at most ${MAX_CANDIDATE_CITIES} accepted cities. Dismiss one first or plan fewer stops.`,
    );
  }
}

/**
 * Anyone in the trip can suggest a country. A suggestion is a row the group can see, not a change
 * to the plan; the coordinator's own pick is accepted straight away.
 */
export async function suggestCountry(store: Services, raw: unknown): Promise<{ status: "suggested" | "accepted" }> {
  const input = parseInput(suggestCountryInput, raw);
  if (!isCountryCode(input.countryCode)) throw new ServiceError("invalid_input", "Choose a country from the list.");
  const userId = await requireUser(store);
  const role = await requireMember(store, input.tripId, userId);
  const existing = await store.listCountries(input.tripId);
  if (existing.some((c) => c.countryCode === input.countryCode)) {
    throw new ServiceError("conflict", `${countryName(input.countryCode)} is already on the list.`);
  }
  const status = role === "coordinator" ? "accepted" : "suggested";
  await store.insertCountry({ tripId: input.tripId, countryCode: input.countryCode, status, suggestedBy: userId });
  return { status };
}

/**
 * Suggests a catalog city. The country comes from the catalog, never from the request. A member's
 * city is a suggestion (and adds its country as a suggestion when missing); the coordinator's is
 * accepted and counts against the 8-city cap.
 */
export async function suggestCity(store: Services, raw: unknown): Promise<DestinationRow> {
  const input = parseInput(suggestCityInput, raw);
  const city = findCatalogCity(input.catalogId);
  const code = city ? countryCodeOfCity(city) : null;
  if (!city || !code) throw new ServiceError("invalid_input", "Choose a city from the list.");
  const userId = await requireUser(store);
  const role = await requireMember(store, input.tripId, userId);

  const [destinations, countries] = await Promise.all([store.listDestinations(input.tripId), store.listCountries(input.tripId)]);
  const label = formatCity(city);
  if (destinations.some((d) => d.name === label)) throw new ServiceError("conflict", `${label} is already on the list.`);
  const status = role === "coordinator" ? "accepted" : "suggested";
  if (status === "accepted") assertCapRoom(destinations.filter(isAccepted).length);
  if (!countries.some((c) => c.countryCode === code)) {
    await store.insertCountry({ tripId: input.tripId, countryCode: code, status, suggestedBy: userId });
  }
  return store.insertDestination({
    tripId: input.tripId,
    name: label,
    suggestedBy: userId,
    lat: city.lat,
    lng: city.lng,
    countryCode: code,
    status,
  });
}

/** Coordinator accepts a suggested country, city or member-proposed fixed event. */
export async function acceptSuggestion(store: Services, raw: unknown): Promise<void> {
  const input = parseInput(reviewSuggestionInput, raw);
  const userId = await requireUser(store);
  await requireCoordinator(store, input.tripId, userId);

  if (input.kind === "country") {
    if (!(await store.acceptCountry(input.tripId, input.id))) throw new ServiceError("not_found");
    return;
  }
  if (input.kind === "fixed_event") {
    const events = await store.listFixedEvents(input.tripId);
    const event = events.find((e) => e.id === input.id);
    if (!event) throw new ServiceError("not_found");
    const dests = await store.listDestinations(input.tripId);
    if (!dests.find((d) => d.id === event.destinationId && isAccepted(d))) {
      throw new ServiceError("conflict", "Accept the city first, then the event.");
    }
    if (!(await store.acceptFixedEvent(input.tripId, input.id))) throw new ServiceError("not_found");
    return;
  }
  const dests = await store.listDestinations(input.tripId);
  const dest = dests.find((d) => d.id === input.id);
  if (!dest) throw new ServiceError("not_found");
  if (isAccepted(dest)) return;
  assertCapRoom(dests.filter(isAccepted).length);
  if (!(await store.acceptDestination(input.tripId, input.id))) throw new ServiceError("not_found");
  // Accepting a city accepts its country: a plan cannot hold a city whose country is only an idea.
  if (dest.countryCode) await store.acceptCountry(input.tripId, dest.countryCode);
}

/**
 * Coordinator dismisses a suggestion. Only suggestions can be dismissed here: an accepted city
 * or event is removed through the existing remove flows. Dismissing a suggested country also
 * removes the suggested cities inside it.
 */
export async function dismissSuggestion(store: Services, raw: unknown): Promise<void> {
  const input = parseInput(reviewSuggestionInput, raw);
  const userId = await requireUser(store);
  await requireCoordinator(store, input.tripId, userId);

  if (input.kind === "country") {
    const countries = await store.listCountries(input.tripId);
    const country = countries.find((c) => c.countryCode === input.id);
    if (!country) throw new ServiceError("not_found");
    if (isAccepted(country)) throw new ServiceError("conflict", "Only a suggested country can be dismissed.");
    const dests = await store.listDestinations(input.tripId);
    for (const d of dests) {
      if (d.countryCode === input.id) {
        if (isAccepted(d)) throw new ServiceError("conflict", "Remove the accepted cities in this country first.");
        await store.deleteDestination(input.tripId, d.id);
      }
    }
    if (!(await store.deleteCountry(input.tripId, input.id))) throw new ServiceError("not_found");
    return;
  }
  if (input.kind === "fixed_event") {
    const event = (await store.listFixedEvents(input.tripId)).find((e) => e.id === input.id);
    if (!event) throw new ServiceError("not_found");
    if (isAccepted(event)) throw new ServiceError("conflict", "Only a suggested event can be dismissed here.");
    if (!(await store.deleteFixedEvent(input.tripId, input.id))) throw new ServiceError("not_found");
    return;
  }
  const dest = (await store.listDestinations(input.tripId)).find((d) => d.id === input.id);
  if (!dest) throw new ServiceError("not_found");
  if (isAccepted(dest)) throw new ServiceError("conflict", "Only a suggested city can be dismissed here.");
  if (!(await store.deleteDestination(input.tripId, input.id))) throw new ServiceError("not_found");
}

/**
 * One open answer from the caller on a city that is on the table (suggested or accepted).
 * Everyone in the trip sees it. Re-tapping the same answer changes nothing, so a ranked
 * position survives.
 */
export async function setCityAnswer(store: Services, raw: unknown) {
  const input = parseInput(setCityAnswerInput, raw);
  const userId = await requireUser(store);
  await requireMember(store, input.tripId, userId);
  const dests = await store.listDestinations(input.tripId);
  if (!dests.some((d) => d.id === input.destinationId)) throw new ServiceError("not_found");
  const mine = (await store.listPreferences(input.tripId)).find((p) => p.userId === userId && p.destinationId === input.destinationId);
  if (mine?.zone === input.zone) return mine;
  return store.upsertCityAnswer({ tripId: input.tripId, destinationId: input.destinationId, userId, zone: input.zone });
}

/**
 * A fixed event for a city. The coordinator's is accepted and binds the plan (it must sit inside
 * the trip dates: the last night is the one before the end date). A member's is a request.
 */
export async function proposeFixedEvent(store: Services, raw: unknown): Promise<FixedEventRow> {
  const input = parseInput(proposeFixedEventInput, raw);
  const userId = await requireUser(store);
  const role = await requireMember(store, input.tripId, userId);
  const [trip, dests] = await Promise.all([store.getTrip(input.tripId), store.listDestinations(input.tripId)]);
  if (!trip) throw new ServiceError("not_found");
  if (!dests.some((d) => d.id === input.destinationId)) throw new ServiceError("not_found");
  if (!trip.startDate || !trip.endDate || input.date < trip.startDate || input.date >= trip.endDate) {
    throw new ServiceError("invalid_input", "The event must fall inside the trip dates.");
  }
  return store.insertFixedEvent(input.tripId, {
    destinationId: input.destinationId,
    label: input.label,
    startDate: input.date,
    endDate: input.date,
    status: role === "coordinator" ? "accepted" : "suggested",
    suggestedBy: userId,
  });
}

/**
 * Coordinator moves the trip from ranking to Compare routes (any time: the group can be waiting
 * on one member, and the coordinator makes the call). Suggest and rank is one stage; a stored
 * `suggest_and_rate` is read as `rank_cities` by the store, so there is no empty rating stage.
 */
export async function advanceTripStage(store: Services, raw: unknown): Promise<{ stage: TripStage }> {
  const { tripId } = parseInput(advanceTripStageInput, raw);
  const userId = await requireUser(store);
  await requireCoordinator(store, tripId, userId);
  const trip = await store.getTrip(tripId);
  if (!trip) throw new ServiceError("not_found");
  if (trip.stage !== "rank_cities") throw new ServiceError("conflict", "This trip cannot move forward from here.");
  await store.setTripStage(tripId, "compare_routes");
  return { stage: "compare_routes" };
}

/**
 * Coordinator turns voting back on for a trip that skipped it or has moved on to Compare routes.
 * The one backward move; an approved plan stays approved.
 */
export async function reopenVoting(store: Services, raw: unknown): Promise<{ stage: TripStage }> {
  const { tripId } = parseInput(advanceTripStageInput, raw);
  const userId = await requireUser(store);
  await requireCoordinator(store, tripId, userId);
  const trip = await store.getTrip(tripId);
  if (!trip) throw new ServiceError("not_found");
  if (trip.stage !== "compare_routes") throw new ServiceError("conflict", "Voting can only be turned back on while the group compares routes.");
  await store.setTripStage(tripId, "rank_cities");
  return { stage: "rank_cities" };
}

/**
 * Saves the caller's three-zone board. Every listed city must be an accepted, optional city: the
 * pinned ones (must-visit or with an accepted event) are never ranked.
 */
export async function saveMyRankingBoard(store: Services, raw: unknown): Promise<void> {
  const input = parseInput(saveMyRankingInput, raw);
  const userId = await requireUser(store);
  const role = await requireMember(store, input.tripId, userId);
  if (role === "coordinator") throw new ServiceError("forbidden", "The coordinator does not rank. Members rank the cities.");
  const trip = await store.getTrip(input.tripId);
  if (!trip) throw new ServiceError("not_found");
  if (trip.stage !== "rank_cities") throw new ServiceError("conflict", "Ranking is closed. The coordinator can turn voting back on.");

  const [dests, constraints, events] = await Promise.all([
    store.listDestinations(input.tripId),
    store.listDestinationConstraints(input.tripId),
    store.listFixedEvents(input.tripId),
  ]);
  const pinned = pinnedDestinationIds(constraints, events);
  const rankable = new Set(dests.filter((d) => isAccepted(d) && !pinned.has(d.id)).map((d) => d.id));
  const all = [...input.loveIt, ...input.sure, ...input.pass];
  if (new Set(all).size !== all.length) throw new ServiceError("invalid_input", "A city can sit in one zone only.");
  if (all.some((id) => !rankable.has(id))) throw new ServiceError("invalid_input", "Only accepted, optional cities can be ranked.");
  await store.saveMyCityRanking(input.tripId, { loveIt: input.loveIt, sure: input.sure, pass: input.pass });
}
