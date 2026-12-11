import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateRouteOptions } from "@/domain";
import { HOME_ID, buildEngineInput, hashEngineInput, type EngineSnapshot } from "./engine-input";
import type { CityCostRow } from "./pricing-store";
import type { QuoteRow } from "./store";

const NOW = new Date("2026-11-10T12:00:00Z");
const alice = "00000000-0000-4000-8000-00000000000a";
const bob = "00000000-0000-4000-8000-00000000000b";
const tokyo = "10000000-0000-4000-8000-000000000001";
const seoul = "10000000-0000-4000-8000-000000000002";
const hk = "10000000-0000-4000-8000-000000000003";

function quote(over: Partial<QuoteRow> = {}): QuoteRow {
  return {
    id: randomUUID(),
    kind: "leg",
    mode: "flight",
    fromDestinationId: tokyo,
    toDestinationId: seoul,
    returnFromDestinationId: null,
    originAirport: null,
    destinationAirport: null,
    durationMinutes: 150,
    returnMinutes: null,
    amountMinor: 20000,
    currency: "USD",
    adults: 1,
    source: "manual",
    scope: "shared",
    provider: null,
    fetchedAt: "2026-11-09T00:00:00Z",
    expiresAt: null,
    createdBy: alice,
    ...over,
  };
}

function cost(over: Partial<CityCostRow> = {}): CityCostRow {
  return {
    id: randomUUID(),
    destinationId: tokyo,
    category: "lodging",
    // A machine lodging row is the nightly rate of one room; with two members each pays half.
    lowMinor: 8000,
    midMinor: 12000,
    highMinor: 18000,
    currency: "USD",
    source: "live",
    provider: "serpapi_google_hotels",
    scope: "shared",
    pricedCheckIn: null,
    pricedCheckOut: null,
    fxRate: null,
    fxDate: null,
    fetchedAt: "2026-11-09T00:00:00Z",
    expiresAt: "2026-11-12T00:00:00Z",
    createdBy: null,
    ...over,
  };
}

/** Both categories for the given cities, so the engine has a complete input. */
function fullCosts(cities = [tokyo, seoul]): CityCostRow[] {
  return cities.flatMap((d) => [
    cost({ destinationId: d, category: "lodging" }),
    cost({ destinationId: d, category: "daily_spend", lowMinor: 2000, midMinor: 3000, highMinor: 5000, source: "estimate", provider: "claude" }),
  ]);
}

function snapshot(over: Partial<EngineSnapshot> = {}): EngineSnapshot {
  return {
    trip: {
      id: randomUUID(),
      name: "Asia",
      startDate: "2027-03-01",
      endDate: "2027-03-11",
      status: "planning",
      groupTargetMinor: null,
      baseCurrency: "USD",
      stage: "rank_cities",
    },
    constraints: null,
    members: [
      { userId: bob, role: "member", displayName: "Bob", homeAirport: "YYZ" },
      { userId: alice, role: "coordinator", displayName: "Alice", homeAirport: null },
    ],
    destinations: [
      { id: seoul, name: "Seoul", suggestedBy: alice },
      { id: tokyo, name: "Tokyo", suggestedBy: alice },
    ],
    destinationConstraints: [],
    fixedEvents: [],
    preferences: [
      { destinationId: tokyo, userId: bob, score: 2 },
      { destinationId: seoul, userId: alice, score: 1 },
    ],
    quotes: [],
    cityCosts: fullCosts(),
    ...over,
  };
}

const ok = (snap: EngineSnapshot, viewerId?: string) => {
  const r = buildEngineInput(snap, NOW, viewerId);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r;
};

describe("buildEngineInput mapping", () => {
  it("takes currency and dates from the trip and cities from destinations", () => {
    const { input } = ok(snapshot());
    expect(input.currency).toBe("USD");
    expect([input.startDate, input.endDate]).toEqual(["2027-03-01", "2027-03-11"]);
    expect(input.cities.map((c) => c.id)).toEqual([tokyo, seoul]); // sorted by id
    expect(input.cities.map((c) => c.name)).toEqual(["Tokyo", "Seoul"]);
  });

  it("passes destination coordinates to the engine city, and omits them when absent", () => {
    const snap = snapshot();
    snap.destinations = [
      { id: seoul, name: "Seoul", suggestedBy: alice, lat: 37.57, lng: 126.98 },
      { id: tokyo, name: "Tokyo", suggestedBy: alice, lat: null, lng: null },
    ];
    const { input } = ok(snap);
    const byId = new Map(input.cities.map((c) => [c.id, c]));
    expect(byId.get(seoul)).toMatchObject({ lat: 37.57, lng: 126.98 });
    expect(byId.get(tokyo)).not.toHaveProperty("lat");
  });

  it("defaults a destination without constraints to min 1 night, no max, required", () => {
    const { input } = ok(snapshot());
    for (const c of input.cities) {
      expect(c.minNights).toBe(1);
      expect(c.maxNights).toBeUndefined();
    }
    expect(input.accepted).toEqual([tokyo, seoul].sort());
    expect(input.mustInclude).toBeUndefined();
    expect(input.lockedOrder).toBeUndefined();
    expect(input.startCity).toBeUndefined();
    expect(input.endCity).toBeUndefined();
  });

  it("maps stay rules, must-visit, lock order and start and end cities", () => {
    const { input } = ok(
      snapshot({
        destinationConstraints: [
          { destinationId: tokyo, minNights: 3, maxNights: 5, mustInclude: true, lockPosition: 2 },
          { destinationId: seoul, minNights: 2, maxNights: null, mustInclude: false, lockPosition: 1 },
        ],
        constraints: {
          departureAirport: "YYZ",
          startDestinationId: seoul,
          endDestinationId: tokyo,
          earliestStart: null,
          latestEnd: null,
          minNights: null,
          maxNights: null,
        },
      }),
    );
    expect(input.cities.find((c) => c.id === tokyo)).toMatchObject({ minNights: 3, maxNights: 5 });
    expect(input.cities.find((c) => c.id === seoul)).toMatchObject({ minNights: 2 });
    expect(input.accepted).toEqual([tokyo, seoul].sort()); // every destination is accepted
    expect(input.mustInclude).toEqual([tokyo]); // only the flagged one is must-visit
    expect(input.lockedOrder).toEqual([seoul, tokyo]);
    expect([input.startCity, input.endCity]).toEqual([seoul, tokyo]);
  });

  it("plans only accepted cities and accepted events, and turns zone answers into boards", () => {
    const eventId = randomUUID();
    const { input } = ok(
      snapshot({
        destinations: [
          { id: seoul, name: "Seoul", suggestedBy: alice, status: "accepted" },
          { id: tokyo, name: "Tokyo", suggestedBy: alice, status: "accepted" },
          { id: hk, name: "Hong Kong", suggestedBy: bob, status: "suggested" },
        ],
        fixedEvents: [
          { id: eventId, destinationId: tokyo, label: "Concert", startDate: "2027-03-05", endDate: "2027-03-06", status: "suggested", suggestedBy: bob },
        ],
        preferences: [
          { destinationId: seoul, userId: bob, score: null, zone: "love_it", rankOrder: 1 },
          { destinationId: tokyo, userId: bob, score: null, zone: "love_it", rankOrder: 0 },
          { destinationId: hk, userId: bob, score: null, zone: "pass", rankOrder: null },
        ],
      }),
    );
    expect(input.cities.map((c) => c.id).sort()).toEqual([seoul, tokyo].sort());
    expect(input.fixedEvents).toEqual([]);
    expect(input.preferences).toEqual([]);
    expect(input.preferenceBoards).toEqual([{ travelerId: bob, loveIt: [tokyo, seoul], sure: [], pass: [] }]);
  });

  it("maps fixed events and preferences", () => {
    const eventId = randomUUID();
    const { input } = ok(
      snapshot({
        destinations: [
          { id: seoul, name: "Seoul", suggestedBy: alice },
          { id: tokyo, name: "Tokyo", suggestedBy: alice },
          { id: hk, name: "Hong Kong", suggestedBy: alice },
        ],
        fixedEvents: [{ id: eventId, destinationId: hk, label: "Sevens", startDate: "2027-03-05", endDate: "2027-03-07" }],
      }),
    );
    expect(input.fixedEvents).toEqual([{ id: eventId, cityId: hk, startDate: "2027-03-05", endDate: "2027-03-07", label: "Sevens" }]);
    // Alice is the coordinator: her answer does not reach the engine.
    expect(input.preferences).toEqual([{ travelerId: bob, cityId: tokyo, score: 2 }]);
  });

  it("drops the coordinator's answers from boards and scores, and keeps their must-visit flag", () => {
    const { input } = ok(
      snapshot({
        destinations: [
          { id: seoul, name: "Seoul", suggestedBy: alice, status: "accepted" },
          { id: tokyo, name: "Tokyo", suggestedBy: alice, status: "accepted" },
        ],
        destinationConstraints: [{ destinationId: seoul, minNights: 2, maxNights: null, mustInclude: true, lockPosition: null }],
        preferences: [
          { destinationId: seoul, userId: alice, score: 2, zone: "love_it", rankOrder: 0 },
          { destinationId: tokyo, userId: alice, score: null, zone: "pass", rankOrder: 0 },
          { destinationId: tokyo, userId: bob, score: null, zone: "love_it", rankOrder: 0 },
        ],
      }),
    );
    expect(input.preferences).toEqual([]);
    expect(input.preferenceBoards).toEqual([{ travelerId: bob, loveIt: [tokyo], sure: [], pass: [] }]);
    expect(input.mustInclude).toEqual([seoul]);
  });

  it("with no member answers (voting skipped) there are no boards and every city weighs the same", () => {
    const quotes = [
      quote({ fromDestinationId: null, toDestinationId: tokyo }),
      quote({ fromDestinationId: null, toDestinationId: seoul }),
      quote({ fromDestinationId: tokyo, toDestinationId: null }),
      quote({ fromDestinationId: seoul, toDestinationId: null }),
      quote({ fromDestinationId: tokyo, toDestinationId: seoul }),
      quote({ fromDestinationId: seoul, toDestinationId: tokyo }),
    ];
    const none = ok(snapshot({ quotes, preferences: [] })).input;
    const coordinatorOnly = ok(
      snapshot({ quotes, preferences: [{ destinationId: seoul, userId: alice, score: null, zone: "love_it", rankOrder: 0 }] }),
    ).input;
    expect(none.preferenceBoards).toBeUndefined();
    expect(none.preferences).toEqual([]);
    expect(hashEngineInput(coordinatorOnly)).toBe(hashEngineInput(none));
    const result = generateRouteOptions(none);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.alternatives.length).toBeGreaterThan(0);
    for (const a of result.alternatives) expect(a.route.metrics.satisfaction).toBe(0);
  });

  it("makes travelers from members, all sharing one home", () => {
    const { input } = ok(snapshot());
    expect(input.travelers).toEqual([
      { id: alice, name: "Alice", home: HOME_ID },
      { id: bob, name: "Bob", home: HOME_ID },
    ]);
  });

  it("maps city legs, home legs and long-haul fares with their source metadata", () => {
    const homeOut = quote({ fromDestinationId: null, toDestinationId: tokyo, amountMinor: 90000 });
    const homeBack = quote({ fromDestinationId: seoul, toDestinationId: null, amountMinor: 80000 });
    const fare = quote({
      kind: "long_haul_fare",
      fromDestinationId: null,
      toDestinationId: tokyo,
      returnFromDestinationId: seoul,
      returnMinutes: 800,
      durationMinutes: 780,
      amountMinor: 150000,
      provider: "me",
    });
    const { input } = ok(snapshot({ quotes: [quote(), homeOut, homeBack, fare] }));
    expect(input.legs).toHaveLength(3);
    expect(input.legs.find((l) => l.from === HOME_ID)).toMatchObject({ to: tokyo, pricePerPerson: { source: "manual" } });
    expect(input.legs.find((l) => l.to === HOME_ID)).toMatchObject({ from: seoul });
    expect(input.longHaulFares).toEqual([
      {
        home: HOME_ID,
        outboundTo: tokyo,
        returnFrom: seoul,
        outboundMinutes: 780,
        returnMinutes: 800,
        pricePerPerson: { price: { amountMinor: 150000, currency: "USD" }, source: "manual", provider: "me", fetchedAt: "2026-11-09T00:00:00Z" },
      },
    ]);
  });

  it("produces input the engine accepts", () => {
    const quotes = [
      quote({ fromDestinationId: null, toDestinationId: tokyo }),
      quote({ fromDestinationId: null, toDestinationId: seoul }),
      quote({ fromDestinationId: tokyo, toDestinationId: null }),
      quote({ fromDestinationId: seoul, toDestinationId: null }),
      quote({ fromDestinationId: tokyo, toDestinationId: seoul }),
      quote({ fromDestinationId: seoul, toDestinationId: tokyo }),
    ];
    const result = generateRouteOptions(ok(snapshot({ quotes })).input);
    expect(result.ok).toBe(true);
  });
});

const costsFor = (snap: EngineSnapshot, viewerId?: string) => {
  const r = buildEngineInput(snap, NOW, viewerId);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r;
};
const tokyoCosts = (snap: EngineSnapshot, viewerId?: string) =>
  costsFor(snap, viewerId).input.cityCosts.find((c) => c.cityId === tokyo)!;
const withTokyo = (rows: CityCostRow[]) => snapshot({ cityCosts: [...fullCosts([seoul]), ...rows, ...fullCosts([tokyo]).filter((r) => r.category === "daily_spend")] });

describe("lodging scales with group size", () => {
  const member = (n: number) => ({ userId: `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`, role: "member" as const, displayName: `M${n}`, homeAirport: null });
  const perPerson = (travelers: number, rate = 12000) => {
    const base = snapshot();
    const members = Array.from({ length: travelers }, (_, i) => member(i + 1));
    const c = tokyoCosts({ ...base, members, cityCosts: [cost({ lowMinor: rate, midMinor: rate, highMinor: rate }), ...fullCosts([seoul]), ...fullCosts([tokyo]).filter((r) => r.category === "daily_spend")] });
    return c.lodgingPerPersonPerNight.price.amountMinor;
  };

  it("a solo traveler pays the full room, two split it, three take two rooms, four take two rooms", () => {
    expect(perPerson(1)).toBe(12000);
    expect(perPerson(2)).toBe(6000);
    expect(perPerson(3)).toBe(8000);
    expect(perPerson(4)).toBe(6000);
  });

  it("scales the range with the same rule and leaves daily spend per person", () => {
    const members = [member(1), member(2), member(3)];
    const c = tokyoCosts({ ...snapshot(), members, cityCosts: [cost(), ...fullCosts([seoul]), ...fullCosts([tokyo]).filter((r) => r.category === "daily_spend")] });
    expect(c.lodgingRange).toEqual({ low: { amountMinor: 5333, currency: "USD" }, high: { amountMinor: 12000, currency: "USD" } });
    expect(c.dailySpendPerPerson.price.amountMinor).toBe(3000);
  });

  it("leaves manual lodging entries as they are", () => {
    const manual = cost({ source: "manual", provider: null, scope: "mine", createdBy: alice, lowMinor: 5000, midMinor: 5000, highMinor: 5000, expiresAt: null });
    const members = [member(1), member(2), member(3)];
    const c = tokyoCosts({ ...snapshot(), members, cityCosts: [manual, ...fullCosts([seoul]), ...fullCosts([tokyo]).filter((r) => r.category === "daily_spend")] }, alice);
    expect(c.lodgingPerPersonPerNight.price.amountMinor).toBe(5000);
  });
});

describe("stored city costs (seam 2)", () => {
  it("feeds the mid tier to the engine and carries low and high as ranges", () => {
    const c = tokyoCosts(snapshot());
    expect(c.lodgingPerPersonPerNight).toMatchObject({ price: { amountMinor: 6000, currency: "USD" }, source: "live", provider: "serpapi_google_hotels" });
    expect(c.lodgingRange).toEqual({ low: { amountMinor: 4000, currency: "USD" }, high: { amountMinor: 9000, currency: "USD" } });
    expect(c.dailySpendPerPerson).toMatchObject({ price: { amountMinor: 3000 }, source: "estimate" });
    expect(c.dailySpendRange?.high.amountMinor).toBe(5000);
  });

  it("reports a city with no stored row as missing, never as zero", () => {
    const r = costsFor(snapshot({ cityCosts: fullCosts([seoul]) }));
    expect(r.input.cityCosts.map((c) => c.cityId)).toEqual([seoul]);
    expect(r.missingCityCosts).toEqual([
      { cityId: tokyo, category: "lodging" },
      { cityId: tokyo, category: "daily_spend" },
    ]);
    expect(generateRouteOptions(r.input).ok).toBe(false);
  });

  it("reports only the missing category when the other exists", () => {
    const r = costsFor(snapshot({ cityCosts: fullCosts([seoul]).concat(fullCosts([tokyo]).filter((x) => x.category === "lodging")) }));
    expect(r.missingCityCosts).toEqual([{ cityId: tokyo, category: "daily_spend" }]);
    expect(r.input.cityCosts.map((c) => c.cityId)).toEqual([seoul]);
  });

  it("prefers live over estimate over synthetic, and the newest within a source", () => {
    const rows = [
      cost({ source: "synthetic", midMinor: 2, lowMinor: 2, highMinor: 2 }),
      cost({ source: "estimate", midMinor: 4, lowMinor: 4, highMinor: 4 }),
      cost({ source: "live", midMinor: 6, lowMinor: 6, highMinor: 6, fetchedAt: "2026-11-01T00:00:00Z" }),
      cost({ source: "live", midMinor: 8, lowMinor: 8, highMinor: 8, fetchedAt: "2026-11-08T00:00:00Z" }),
    ];
    expect(tokyoCosts(withTokyo(rows)).lodgingPerPersonPerNight.price.amountMinor).toBe(4);
    expect(tokyoCosts(withTokyo(rows.slice(0, 2))).lodgingPerPersonPerNight.source).toBe("estimate");
  });

  it("lets the viewer's own mine entry beat a shared manual entry, which beats live", () => {
    const manual = (over: Partial<CityCostRow>) =>
      cost({ source: "manual", provider: null, createdBy: alice, lowMinor: 10000, midMinor: 10000, highMinor: 10000, ...over });
    const rows = [cost(), manual({ scope: "shared", createdBy: bob, midMinor: 8000, lowMinor: 8000, highMinor: 8000 })];
    // shared 8000 total over 2 members, one night by default
    expect(tokyoCosts(withTokyo(rows), alice).lodgingPerPersonPerNight).toMatchObject({ price: { amountMinor: 4000 }, source: "manual" });
    const mine = manual({ scope: "mine", createdBy: alice, midMinor: 2500, lowMinor: 2500, highMinor: 2500 });
    expect(tokyoCosts(withTokyo([...rows, mine]), alice).lodgingPerPersonPerNight.price.amountMinor).toBe(2500);
  });

  it("takes the newest shared manual entry when several exist", () => {
    const m = (amt: number, at: string) =>
      cost({ source: "manual", provider: null, createdBy: bob, lowMinor: amt, midMinor: amt, highMinor: amt, fetchedAt: at, expiresAt: null });
    const rows = [m(2000, "2026-11-01T00:00:00Z"), m(6000, "2026-11-05T00:00:00Z")];
    expect(tokyoCosts(withTokyo(rows), alice).lodgingPerPersonPerNight.price.amountMinor).toBe(3000);
  });

  it("divides a shared total by the member count, and by nights when the stay dates are known", () => {
    const row = cost({ source: "manual", provider: null, createdBy: bob, lowMinor: 60000, midMinor: 60000, highMinor: 60000, pricedCheckIn: "2027-03-01", pricedCheckOut: "2027-03-04", expiresAt: null });
    // 60000 / 2 members / 3 nights
    const c = tokyoCosts(withTokyo([row]), alice);
    expect(c.lodgingPerPersonPerNight.price.amountMinor).toBe(10000);
    expect(c.lodgingRange?.low.amountMinor).toBe(10000);
  });

  it("recomputes the shared split when membership changes", () => {
    const row = cost({ source: "manual", provider: null, createdBy: bob, lowMinor: 12000, midMinor: 12000, highMinor: 12000, expiresAt: null });
    const two = snapshot({ cityCosts: withTokyo([row]).cityCosts });
    const three = snapshot({
      cityCosts: two.cityCosts,
      members: [...two.members, { userId: "00000000-0000-4000-8000-00000000000c", role: "member", displayName: "Cy", homeAirport: null }],
    });
    expect(tokyoCosts(two, alice).lodgingPerPersonPerNight.price.amountMinor).toBe(6000);
    expect(tokyoCosts(three, alice).lodgingPerPersonPerNight.price.amountMinor).toBe(4000);
  });

  it("never lets another member's mine entry affect the viewer, or anyone with no viewer", () => {
    const bobMine = cost({ source: "manual", provider: null, scope: "mine", createdBy: bob, lowMinor: 1, midMinor: 1, highMinor: 1, expiresAt: null });
    const snap = withTokyo([cost(), bobMine]);
    expect(tokyoCosts(snap, alice).lodgingPerPersonPerNight.price.amountMinor).toBe(6000);
    expect(tokyoCosts(snap).lodgingPerPersonPerNight.price.amountMinor).toBe(6000);
    expect(tokyoCosts(snap, bob).lodgingPerPersonPerNight.price.amountMinor).toBe(1);
  });

  it("never prices a route with another member's mine leg quote, or with any when there is no viewer", () => {
    const bobLeg = quote({ scope: "mine", createdBy: bob, fromDestinationId: tokyo, toDestinationId: seoul, amountMinor: 1 });
    const snap = snapshot({ quotes: [bobLeg] });
    const prices = (viewer?: string) => ok(snap, viewer).input.legs.map((l) => l.pricePerPerson.price.amountMinor);
    expect(prices()).toEqual([]);
    expect(prices(alice)).toEqual([]);
    expect(prices(bob)).toEqual([1]);
  });

  it("keeps a stale row but flags it", () => {
    const r = costsFor(snapshot({ cityCosts: withTokyo([cost({ expiresAt: "2026-11-10T12:00:00Z" })]).cityCosts }));
    expect(r.staleCityCosts).toEqual([{ cityId: tokyo, category: "lodging" }]);
    expect(r.input.cityCosts.find((c) => c.cityId === tokyo)?.lodgingPerPersonPerNight.price.amountMinor).toBe(6000);
  });

  it("ignores rows in another currency and rows for cities that are not planned", () => {
    const eur = cost({ currency: "EUR", midMinor: 1, lowMinor: 1, highMinor: 1, fetchedAt: "2026-11-09T12:00:00Z" });
    const other = cost({ destinationId: randomUUID() });
    const snap = withTokyo([cost(), eur, other]);
    expect(tokyoCosts(snap).lodgingPerPersonPerNight.price.amountMinor).toBe(6000);
  });

  it("changes the hash when a stored cost changes", () => {
    const a = hashEngineInput(costsFor(snapshot()).input);
    const b = hashEngineInput(costsFor(snapshot({ cityCosts: withTokyo([cost({ midMinor: 6500, highMinor: 9000 })]).cityCosts })).input);
    expect(a).not.toBe(b);
  });
});

describe("quote filtering", () => {
  const reasons = (quotes: QuoteRow[]) =>
    ok(snapshot({ quotes })).excludedQuotes.map((e) => [e.quoteId, e.reason]);

  it("drops an expired quote and says why", () => {
    const q = quote({ expiresAt: "2026-11-10T11:59:59Z" });
    const r = ok(snapshot({ quotes: [q] }));
    expect(r.input.legs).toEqual([]);
    expect(reasons([q])).toEqual([[q.id, "expired"]]);
  });

  it("treats a quote expiring exactly now as expired, and a future one as live", () => {
    const now = quote({ expiresAt: NOW.toISOString() });
    const future = quote({ expiresAt: "2026-11-10T12:00:01Z" });
    expect(reasons([now, future])).toEqual([[now.id, "expired"]]);
  });

  it("drops a quote in another currency", () => {
    const q = quote({ currency: "EUR" });
    expect(reasons([q])).toEqual([[q.id, "currency_mismatch"]]);
    expect(ok(snapshot({ quotes: [q] })).input.legs).toEqual([]);
  });

  it("drops a quote for more than one adult", () => {
    const q = quote({ adults: 2 });
    expect(reasons([q])).toEqual([[q.id, "adults_not_one"]]);
    expect(ok(snapshot({ quotes: [q] })).input.legs).toEqual([]);
  });

  it("reports one reason per dropped quote and keeps good ones", () => {
    const good = quote();
    const bad = quote({ currency: "EUR", adults: 3 });
    const r = ok(snapshot({ quotes: [good, bad] }));
    expect(r.input.legs).toHaveLength(1);
    expect(r.excludedQuotes).toEqual([{ quoteId: bad.id, reason: "currency_mismatch" }]);
  });
});

describe("refreshed machine quotes", () => {
  it("uses only the newest live quote for a leg and reports the older one as superseded", () => {
    const old = quote({ source: "live", amountMinor: 20000, fetchedAt: "2026-11-09T00:00:00Z" });
    const fresh = quote({ source: "live", amountMinor: 26000, fetchedAt: "2026-11-09T12:00:00Z" });
    const r = ok(snapshot({ quotes: [fresh, old] }));
    expect(r.input.legs.map((l) => l.pricePerPerson.price.amountMinor)).toEqual([26000]);
    expect(r.excludedQuotes).toEqual([{ quoteId: old.id, reason: "superseded" }]);
  });

  it("never supersedes a manual quote, and keeps live quotes for different legs", () => {
    const manual = quote({ source: "manual" });
    const live = quote({ source: "live", fetchedAt: "2026-11-09T12:00:00Z" });
    const other = quote({ source: "live", fromDestinationId: seoul, toDestinationId: tokyo });
    expect(ok(snapshot({ quotes: [manual, live, other] })).input.legs).toHaveLength(3);
  });
});

describe("no budget data in the engine input", () => {
  it("never sets a budget ceiling on a traveler and leaks no budget key anywhere", () => {
    const { input } = ok(snapshot());
    for (const t of input.travelers) expect(t).not.toHaveProperty("budgetCeiling");
    const json = JSON.stringify(input).toLowerCase();
    for (const word of ["budget", "ceiling", "headroom", "flexib"]) expect(json).not.toContain(word);
  });

  it("builds without a budget source: the snapshot type has no budget field", () => {
    const keys = Object.keys(snapshot());
    expect(keys.filter((k) => /budget/i.test(k))).toEqual([]);
  });
});

describe("hash stability", () => {
  it("is identical when every list comes back in a different order", () => {
    const quotes = [
      quote({ fromDestinationId: null, toDestinationId: tokyo, amountMinor: 1 }),
      quote({ fromDestinationId: tokyo, toDestinationId: seoul, amountMinor: 2 }),
      quote({ fromDestinationId: seoul, toDestinationId: tokyo, amountMinor: 3, provider: "p" }),
    ];
    const events = [
      { id: "20000000-0000-4000-8000-000000000001", destinationId: tokyo, label: "A", startDate: "2027-03-02", endDate: "2027-03-03" },
      { id: "20000000-0000-4000-8000-000000000002", destinationId: seoul, label: "B", startDate: "2027-03-05", endDate: "2027-03-06" },
    ];
    const a = snapshot({ quotes, fixedEvents: events });
    const b = snapshot({
      quotes: [...quotes].reverse(),
      fixedEvents: [...events].reverse(),
      members: [...a.members].reverse(),
      destinations: [...a.destinations].reverse(),
      preferences: [...a.preferences].reverse(),
      destinationConstraints: [],
    });
    b.trip = a.trip;
    expect(hashEngineInput(ok(b).input)).toBe(hashEngineInput(ok(a).input));
  });

  it("changes when a price changes", () => {
    const base = snapshot({ quotes: [quote()] });
    const changed = snapshot({ quotes: [{ ...base.quotes[0]!, amountMinor: 20001 }] });
    changed.trip = base.trip;
    expect(hashEngineInput(ok(changed).input)).not.toBe(hashEngineInput(ok(base).input));
  });
});

describe("dates", () => {
  const noDates = (constraints: EngineSnapshot["constraints"]) =>
    snapshot({ trip: { ...snapshot().trip, startDate: null, endDate: null }, constraints });
  const constraintRow = (over: Partial<NonNullable<EngineSnapshot["constraints"]>>) => ({
    departureAirport: null,
    startDestinationId: null,
    endDestinationId: null,
    earliestStart: null,
    latestEnd: null,
    minNights: null,
    maxNights: null,
    ...over,
  });

  it("returns a typed error naming what is missing when there are neither dates nor a window", () => {
    const r = buildEngineInput(noDates(null), NOW);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues).toEqual([
      expect.objectContaining({
        code: "missing_dates",
        missing: ["confirmed_dates", "earliest_start", "latest_end", "min_nights", "max_nights"],
      }),
    ]);
  });

  it("names only the window parts that are still missing", () => {
    const r = buildEngineInput(noDates(constraintRow({ earliestStart: "2027-03-01", latestEnd: "2027-04-01" })), NOW);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues[0]).toMatchObject({ code: "missing_dates", missing: ["confirmed_dates", "min_nights", "max_nights"] });
  });

  it("stores a window plus a length but reports that route generation needs confirmed dates", () => {
    const row = constraintRow({ earliestStart: "2027-03-01", latestEnd: "2027-04-01", minNights: 7, maxNights: 14 });
    const r = buildEngineInput(noDates(row), NOW);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues[0]?.code).toBe("flexible_dates_unsupported");
  });

  it("reports missing destinations alongside missing dates", () => {
    const r = buildEngineInput({ ...noDates(null), destinations: [] }, NOW);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.map((i) => i.code)).toEqual(["missing_dates", "no_destinations"]);
  });
});
