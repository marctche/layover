import { describe, expect, it } from "vitest";
import { citiesInCountry } from "@/domain/countries/countries";
import { MemoryDb } from "../../tests/helpers/memory-store";
import { ServiceError } from "./errors";
import { setOwnBudgetAmount } from "./planning";
import { updateDestinationConstraint } from "./plan";
import {
  acceptSuggestion,
  advanceTripStage,
  createTripSetup,
  dismissSuggestion,
  proposeFixedEvent,
  reopenVoting,
  saveMyRankingBoard,
  setCityAnswer,
  suggestCity,
  suggestCountry,
} from "./workspace";
import { getAppHomeView, getCityDetailView, getTripWorkspaceView } from "./workspace-views";

const code = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: unknown) => x);
  return e instanceof ServiceError ? e.code : e === null ? null : "other";
};

const jp = citiesInCountry("JP");
const kr = citiesInCountry("KR");
const cn = citiesInCountry("CN");
const id = (list: ReturnType<typeof citiesInCountry>, name: string) => list.find((c) => c.name === name)!.id;
const TOKYO = id(jp, "Tokyo");
const OSAKA = id(jp, "Osaka");
const SEOUL = id(kr, "Seoul");
const BEIJING = id(cn, "Beijing");

const setupInput = {
  baseCurrency: "USD",
  startDate: "2027-04-06",
  endDate: "2027-04-24",
  departureAirport: "YOW",
  countries: [
    { code: "JP", cities: [{ catalogId: TOKYO, mustVisit: true, events: [{ label: "Concert", date: "2027-04-20" }] }, { catalogId: OSAKA }] },
    { code: "KR", cities: [{ catalogId: SEOUL }] },
  ],
};

async function world() {
  const db = new MemoryDb();
  const alice = db.addUser("Alice Chen");
  const bob = db.addUser("Bob Ng");
  const carol = db.addUser("Carol Ito");
  const eve = db.addUser("Eve Outsider");
  const { tripId } = await createTripSetup(db.as(alice), setupInput);
  db.addMember(tripId, bob);
  db.addMember(tripId, carol);
  return { db, alice, bob, carol, eve, tripId, A: db.as(alice), B: db.as(bob), C: db.as(carol), E: db.as(eve) };
}

describe("createTripSetup", () => {
  it("creates the trip, accepted countries and catalog cities with coordinates, must-visit and events", async () => {
    const { db, tripId, alice } = await world();
    const data = db.data(tripId);
    expect(data.trip.name).toBe("Japan and South Korea");
    expect(data.constraints?.departureAirport).toBe("YOW");
    expect(data.countries.map((c) => [c.countryCode, c.status])).toEqual([["JP", "accepted"], ["KR", "accepted"]]);
    expect(data.destinations).toHaveLength(3);
    const tokyo = data.destinations.find((d) => d.name === "Tokyo, Japan")!;
    expect(tokyo).toMatchObject({ countryCode: "JP", status: "accepted", suggestedBy: alice });
    expect(tokyo.lat).toBeCloseTo(35.7, 0);
    expect(data.destinationConstraints.find((c) => c.destinationId === tokyo.id)?.mustInclude).toBe(true);
    expect(data.fixedEvents).toMatchObject([{ label: "Concert", startDate: "2027-04-20", endDate: "2027-04-20", status: "accepted" }]);
  });

  it("refuses cities outside their country, bad airports, events outside the dates and oversized lists", async () => {
    const db = new MemoryDb();
    const s = db.as(db.addUser("Alice"));
    const bad = (over: object) => code(createTripSetup(s, { ...setupInput, ...over }));
    expect(await bad({ countries: [{ code: "JP", cities: [{ catalogId: SEOUL }] }] })).toBe("invalid_input");
    expect(await bad({ countries: [{ code: "JP", cities: [{ catalogId: TOKYO }, { catalogId: TOKYO }] }] })).toBe("invalid_input");
    expect(await bad({ countries: [{ code: "JP", cities: [] }] })).toBe("invalid_input");
    expect(await bad({ departureAirport: "ZZZ" })).toBe("invalid_input");
    expect(await bad({ endDate: "2027-04-06" })).toBe("invalid_input");
    expect(
      await bad({ countries: [{ code: "JP", cities: [{ catalogId: TOKYO, events: [{ label: "x", date: "2027-04-24" }] }] }] }),
    ).toBe("invalid_input");
    const many = jp.slice(0, 9).map((c) => ({ catalogId: c.id }));
    expect(await bad({ countries: [{ code: "JP", cities: many }] })).toBe("invalid_input");
    expect(await bad({ role: "coordinator" })).toBe("invalid_input");
    expect(db.trips.size).toBe(0);
  });

  it("needs a signed-in user", async () => {
    const db = new MemoryDb();
    expect(await code(createTripSetup(db.as(null), setupInput))).toBe("unauthenticated");
  });
});

describe("suggestions and the coordinator gate", () => {
  it("lets a member suggest a country and a city as suggestions only", async () => {
    const { B, tripId, db } = await world();
    expect(await suggestCountry(B, { tripId, countryCode: "CN" })).toEqual({ status: "suggested" });
    const city = await suggestCity(B, { tripId, catalogId: BEIJING });
    expect(city).toMatchObject({ status: "suggested", countryCode: "CN" });
    // The plan itself is untouched: the engine only sees accepted rows.
    expect(db.data(tripId).destinations.filter((d) => d.status === "accepted")).toHaveLength(3);
  });

  it("adds the missing country as a suggestion when a member suggests a city in it", async () => {
    const { B, tripId, db } = await world();
    await suggestCity(B, { tripId, catalogId: BEIJING });
    expect(db.data(tripId).countries.find((c) => c.countryCode === "CN")?.status).toBe("suggested");
  });

  it("rejects duplicates and unknown countries", async () => {
    const { B, tripId } = await world();
    expect(await code(suggestCountry(B, { tripId, countryCode: "JP" }))).toBe("conflict");
    expect(await code(suggestCountry(B, { tripId, countryCode: "AQ" }))).toBe("invalid_input");
    expect(await code(suggestCity(B, { tripId, catalogId: TOKYO }))).toBe("conflict");
    expect(await code(suggestCity(B, { tripId, catalogId: "0" }))).toBe("invalid_input");
  });

  it("only the coordinator accepts or dismisses", async () => {
    const { A, B, tripId } = await world();
    const city = await suggestCity(B, { tripId, catalogId: BEIJING });
    expect(await code(acceptSuggestion(B, { tripId, kind: "city", id: city.id }))).toBe("forbidden");
    expect(await code(dismissSuggestion(B, { tripId, kind: "city", id: city.id }))).toBe("forbidden");
    await acceptSuggestion(A, { tripId, kind: "city", id: city.id });
    const view = await getTripWorkspaceView(A, { tripId });
    const cnGroup = view.countries.find((g) => g.code === "CN")!;
    expect(cnGroup.status).toBe("accepted"); // accepting a city accepts its country
    expect(cnGroup.cities[0]).toMatchObject({ status: "accepted" });
  });

  it("dismissing a suggested country removes its suggested cities", async () => {
    const { A, B, tripId, db } = await world();
    await suggestCity(B, { tripId, catalogId: BEIJING });
    await dismissSuggestion(A, { tripId, kind: "country", id: "CN" });
    expect(db.data(tripId).countries.some((c) => c.countryCode === "CN")).toBe(false);
    expect(db.data(tripId).destinations.some((d) => d.countryCode === "CN")).toBe(false);
  });

  it("will not dismiss an accepted city or country through the suggestion path", async () => {
    const { A, tripId, db } = await world();
    const tokyo = db.data(tripId).destinations[0]!;
    expect(await code(dismissSuggestion(A, { tripId, kind: "city", id: tokyo.id }))).toBe("conflict");
    expect(await code(dismissSuggestion(A, { tripId, kind: "country", id: "JP" }))).toBe("conflict");
  });

  it("enforces the 8 accepted-city cap on accept, not on suggestions", async () => {
    const { A, B, tripId } = await world(); // 3 accepted
    const extra = jp.filter((c) => c.id !== TOKYO && c.id !== OSAKA).slice(0, 7);
    const ids: string[] = [];
    for (const c of extra) ids.push((await suggestCity(B, { tripId, catalogId: c.id })).id); // 7 suggestions: allowed
    for (const i of ids.slice(0, 5)) await acceptSuggestion(A, { tripId, kind: "city", id: i }); // 3 + 5 = 8
    expect(await code(acceptSuggestion(A, { tripId, kind: "city", id: ids[5]! }))).toBe("conflict");
    // The coordinator suggesting directly is capped the same way.
    expect(await code(suggestCity(A, { tripId, catalogId: BEIJING }))).toBe("conflict");
  });

  it("hides the trip from outsiders", async () => {
    const { E, tripId } = await world();
    expect(await code(suggestCountry(E, { tripId, countryCode: "CN" }))).toBe("not_found");
    expect(await code(getTripWorkspaceView(E, { tripId }))).toBe("not_found");
    expect(await code(acceptSuggestion(E, { tripId, kind: "country", id: "JP" }))).toBe("not_found");
  });
});

describe("fixed-event requests", () => {
  it("a member's event is a request that only the coordinator can accept", async () => {
    const { A, B, tripId, db } = await world();
    const osaka = db.data(tripId).destinations.find((d) => d.name.startsWith("Osaka"))!;
    const ev = await proposeFixedEvent(B, { tripId, destinationId: osaka.id, label: "Festival", date: "2027-04-12" });
    expect(ev.status).toBe("suggested");
    expect(await code(acceptSuggestion(B, { tripId, kind: "fixed_event", id: ev.id }))).toBe("forbidden");
    expect((await getTripWorkspaceView(A, { tripId })).pendingRequests.some((r) => r.kind === "fixed_event")).toBe(true);
    await acceptSuggestion(A, { tripId, kind: "fixed_event", id: ev.id });
    expect(db.data(tripId).fixedEvents.find((e) => e.id === ev.id)?.status).toBe("accepted");
  });

  it("rejects dates outside the trip", async () => {
    const { B, tripId, db } = await world();
    const tokyo = db.data(tripId).destinations[0]!;
    expect(await code(proposeFixedEvent(B, { tripId, destinationId: tokyo.id, label: "x", date: "2027-04-24" }))).toBe("invalid_input");
    expect(await code(proposeFixedEvent(B, { tripId, destinationId: tokyo.id, label: "x", date: "2027-04-05" }))).toBe("invalid_input");
  });
});

describe("open answers", () => {
  it("everyone sees everyone's answer, and a member cannot answer as someone else", async () => {
    const { B, C, tripId, db, bob } = await world();
    const seoul = db.data(tripId).destinations.find((d) => d.name.startsWith("Seoul"))!;
    await setCityAnswer(B, { tripId, destinationId: seoul.id, zone: "love_it" });
    const view = await getTripWorkspaceView(C, { tripId });
    const card = view.countries.flatMap((g) => g.cities).find((c) => c.id === seoul.id)!;
    expect(card.counts).toEqual({ love_it: 1, sure: 0, pass: 0 });
    expect(card.responders).toMatchObject([{ userId: bob, name: "Bob Ng", initials: "BN", zone: "love_it" }]);
    expect(await code(setCityAnswer(B, { tripId, destinationId: seoul.id, zone: "love_it", userId: bob }))).toBe("invalid_input");
    expect(await code(setCityAnswer(B, { tripId, destinationId: seoul.id, zone: "meh" }))).toBe("invalid_input");
  });

  it("re-tapping the same answer keeps a ranked position", async () => {
    const { B, tripId, db } = await world();
    const osaka = db.data(tripId).destinations.find((d) => d.name.startsWith("Osaka"))!;
    const seoul = db.data(tripId).destinations.find((d) => d.name.startsWith("Seoul"))!;
    await saveMyRankingBoard(B, { tripId, loveIt: [seoul.id, osaka.id], sure: [], pass: [] });
    await setCityAnswer(B, { tripId, destinationId: seoul.id, zone: "love_it" });
    expect(db.data(tripId).preferences.find((p) => p.destinationId === seoul.id)?.rankOrder).toBe(0);
    await setCityAnswer(B, { tripId, destinationId: seoul.id, zone: "pass" });
    expect(db.data(tripId).preferences.find((p) => p.destinationId === seoul.id)?.rankOrder).toBeNull();
  });
});

describe("stages and the ranking board", () => {
  it("new trips start in ranking, and only the coordinator moves on to routes", async () => {
    const { A, B, tripId } = await world();
    expect((await getTripWorkspaceView(B, { tripId })).stage).toBe("rank_cities");
    expect(await code(advanceTripStage(B, { tripId }))).toBe("forbidden");
    expect(await advanceTripStage(A, { tripId })).toEqual({ stage: "compare_routes" });
    expect(await code(advanceTripStage(A, { tripId }))).toBe("conflict");
  });

  it("lets the coordinator move to routes before everyone has ranked", async () => {
    const { A, B, tripId } = await world();
    await saveMyRankingBoard(B, { tripId, loveIt: [], sure: [], pass: [] });
    expect(await advanceTripStage(A, { tripId })).toEqual({ stage: "compare_routes" });
  });

  it("a trip that skips voting opens at compare routes with nobody to wait on", async () => {
    const db = new MemoryDb();
    const a = db.as(db.addUser("Alice"));
    const { tripId } = await createTripSetup(a, { ...setupInput, skipVoting: true });
    const view = await getTripWorkspaceView(a, { tripId });
    expect(view.stage).toBe("compare_routes");
    expect(view.waitingOn).toEqual([]);
    expect(view.stageLabel).toBe("Compare routes");
  });

  it("the coordinator can turn voting back on, a member cannot, and only from compare routes", async () => {
    const db = new MemoryDb();
    const alice = db.addUser("Alice");
    const bob = db.addUser("Bob");
    const a = db.as(alice);
    const { tripId } = await createTripSetup(a, { ...setupInput, skipVoting: true });
    db.addMember(tripId, bob);
    const b = db.as(bob);
    // Ranking is closed while voting is off.
    const osaka = db.data(tripId).destinations.find((d) => d.name.startsWith("Osaka"))!;
    expect(await code(saveMyRankingBoard(b, { tripId, loveIt: [osaka.id], sure: [], pass: [] }))).toBe("conflict");
    expect(await code(reopenVoting(b, { tripId }))).toBe("forbidden");
    expect(await reopenVoting(a, { tripId })).toEqual({ stage: "rank_cities" });
    expect(await code(reopenVoting(a, { tripId }))).toBe("conflict");
    const view = await getTripWorkspaceView(b, { tripId });
    expect(view.stage).toBe("rank_cities");
    expect(view.waitingOn).toEqual(["Bob"]);
    await saveMyRankingBoard(b, { tripId, loveIt: [osaka.id], sure: [], pass: [] });
    db.data(tripId).trip.stage = "approved";
    expect(await code(reopenVoting(a, { tripId }))).toBe("conflict");
  });

  it("saves a board only in ranking, never for the coordinator, pinned or suggested cities", async () => {
    const { A, B, tripId, db } = await world();
    const [tokyo, osaka, seoul] = ["Tokyo", "Osaka", "Seoul"].map((n) => db.data(tripId).destinations.find((d) => d.name.startsWith(n))!);
    expect(await code(saveMyRankingBoard(A, { tripId, loveIt: [osaka!.id], sure: [], pass: [] }))).toBe("forbidden");
    // Tokyo is must-visit and has an accepted event: pinned, not rankable.
    expect(await code(saveMyRankingBoard(B, { tripId, loveIt: [tokyo!.id], sure: [], pass: [] }))).toBe("invalid_input");
    const sug = await suggestCity(B, { tripId, catalogId: BEIJING });
    expect(await code(saveMyRankingBoard(B, { tripId, loveIt: [sug.id], sure: [], pass: [] }))).toBe("invalid_input");
    expect(await code(saveMyRankingBoard(B, { tripId, loveIt: [osaka!.id], sure: [osaka!.id], pass: [] }))).toBe("invalid_input");
    await saveMyRankingBoard(B, { tripId, loveIt: [osaka!.id], sure: [seoul!.id], pass: [] });
    const mine = db.data(tripId).preferences.filter((p) => p.userId !== null);
    expect(mine.map((p) => [p.zone, p.rankOrder])).toEqual([["love_it", 0], ["sure", 0]]);
    db.data(tripId).trip.stage = "compare_routes";
    expect(await code(saveMyRankingBoard(B, { tripId, loveIt: [osaka!.id], sure: [], pass: [] }))).toBe("conflict");
  });

  it("marks routes ready when every member, not the coordinator, has ranked every optional city", async () => {
    const { A, B, C, tripId, db } = await world();
    const optional = db.data(tripId).destinations.filter((d) => !d.name.startsWith("Tokyo")).map((d) => d.id);
    await saveMyRankingBoard(B, { tripId, loveIt: [], sure: optional, pass: [] });
    let view = await getTripWorkspaceView(A, { tripId });
    expect(view.readyForRoutes).toBe(false);
    expect(view.waitingOn).toEqual(["Carol Ito"]);
    expect(view.voters).toEqual([{ name: "Bob Ng", ranked: true }, { name: "Carol Ito", ranked: false }]);
    await saveMyRankingBoard(C, { tripId, loveIt: [], sure: [], pass: optional });
    view = await getTripWorkspaceView(A, { tripId });
    expect(view.readyForRoutes).toBe(true);
    expect(view.viewerRanked).toBe(true);
  });

  it("hides stored coordinator answers from the city cards", async () => {
    const { A, B, tripId, db } = await world();
    const osaka = db.data(tripId).destinations.find((d) => d.name.startsWith("Osaka"))!;
    await setCityAnswer(A, { tripId, destinationId: osaka.id, zone: "love_it" });
    await setCityAnswer(B, { tripId, destinationId: osaka.id, zone: "sure" });
    const card = (await getTripWorkspaceView(B, { tripId })).countries.flatMap((g) => g.cities).find((c) => c.id === osaka.id)!;
    expect(card.counts).toEqual({ love_it: 0, sure: 1, pass: 0 });
    expect(card.responders.map((r) => r.name)).toEqual(["Bob Ng"]);
  });
});

describe("workspace view", () => {
  it("gives a member one rank step per country for the optional cities they have not placed", async () => {
    const { B, tripId } = await world();
    const view = await getTripWorkspaceView(B, { tripId });
    // Tokyo is pinned (must-visit and an event), so only Osaka and Seoul are to rank.
    expect(view.nextSteps.map((s) => [s.countryCode, s.kind, s.cityIds.length])).toEqual([["JP", "rank", 1], ["KR", "rank", 1]]);
    expect(view.notifications).toEqual([{ kind: "rank", label: "2 cities to rank", href: `/trips/${tripId}/rank` }]);
  });

  it("clears the rank steps once the member has ranked, and never gives the coordinator any", async () => {
    const { A, B, tripId, db } = await world();
    const optional = db.data(tripId).destinations.filter((d) => !d.name.startsWith("Tokyo")).map((d) => d.id);
    expect((await getTripWorkspaceView(A, { tripId })).nextSteps).toEqual([]);
    expect((await getTripWorkspaceView(B, { tripId })).viewerRanked).toBe(false);
    await saveMyRankingBoard(B, { tripId, loveIt: optional, sure: [], pass: [] });
    const view = await getTripWorkspaceView(B, { tripId });
    expect(view.nextSteps).toEqual([]);
    expect(view.notifications).toEqual([]);
    expect(view.viewerRanked).toBe(true);
  });

  it("tells the coordinator about requests waiting", async () => {
    const { A, B, tripId } = await world();
    await suggestCountry(B, { tripId, countryCode: "CN" });
    const view = await getTripWorkspaceView(A, { tripId });
    expect(view.notifications.some((n) => n.kind === "review")).toBe(true);
    expect(view.pendingRequests).toMatchObject([{ kind: "country", id: "CN", byName: "Bob Ng" }]);
  });

  it("never leaks another member's exact budget, only their band", async () => {
    const { A, B, C, tripId, bob } = await world();
    await setOwnBudgetAmount(B, { tripId, amountMinor: 987654321 });
    await setOwnBudgetAmount(A, { tripId, amountMinor: 250000 });
    const forCarol = await getTripWorkspaceView(C, { tripId });
    const json = JSON.stringify(forCarol);
    expect(json).not.toContain("987654321");
    expect(json).not.toContain("250000");
    expect(forCarol.myBudget).toBeNull();
    expect(forCarol.members.find((m) => m.userId === bob)?.band).toBe("4k_plus");
    // The owner sees their own amount.
    const forBob = await getTripWorkspaceView(B, { tripId });
    expect(forBob.myBudget?.ceilingMinor).toBe(987654321);
    // A city page is built on the same view and carries no amounts either.
    const city = forCarol.countries[0]!.cities[0]!;
    expect(JSON.stringify(await getCityDetailView(C, { tripId, destinationId: city.id }))).not.toContain("987654321");
  });
});

describe("app home and city page", () => {
  it("lists the caller's own trips with countries, initials and stage", async () => {
    const { B, E, tripId } = await world();
    const home = await getAppHomeView(B);
    expect(home.cards).toHaveLength(1);
    expect(home.cards[0]).toMatchObject({
      tripId,
      nights: 18,
      stageLabel: "Suggest and rank",
      countries: [{ code: "JP", name: "Japan" }, { code: "KR", name: "South Korea" }],
    });
    expect(home.cards[0]!.members.map((m) => m.initials)).toEqual(["AC", "BN", "CI"]);
    expect(home.cards[0]!.cities).toHaveLength(3);
    expect((await getAppHomeView(E)).cards).toEqual([]);
  });

  it("shows who suggested a city, every answer, events, and no route impact before a run", async () => {
    const { A, B, tripId, db } = await world();
    const tokyo = db.data(tripId).destinations.find((d) => d.name.startsWith("Tokyo"))!;
    await setCityAnswer(B, { tripId, destinationId: tokyo.id, zone: "love_it" });
    const detail = await getCityDetailView(A, { tripId, destinationId: tokyo.id });
    expect(detail).toMatchObject({ countryName: "Japan", routeImpact: null });
    expect(detail.city).toMatchObject({ suggestedByName: "Alice Chen", mustVisit: true, pinned: true });
    expect(detail.city.fixedEvents).toMatchObject([{ label: "Concert", date: "2027-04-20" }]);
    expect(detail.city.responders).toHaveLength(1);
    expect(await code(getCityDetailView(A, { tripId, destinationId: "00000000-0000-4000-8000-000000000000" }))).toBe("not_found");
  });

  it("lets the coordinator mark a city must-visit through the existing constraint service", async () => {
    const { A, tripId, db } = await world();
    const osaka = db.data(tripId).destinations.find((d) => d.name.startsWith("Osaka"))!;
    await updateDestinationConstraint(A, { tripId, destinationId: osaka.id, mustInclude: true });
    const view = await getTripWorkspaceView(A, { tripId });
    expect(view.countries[0]!.cities.find((c) => c.id === osaka.id)).toMatchObject({ mustVisit: true, pinned: true });
  });
});
