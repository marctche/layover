import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { addManualQuote, removeQuote } from "./constraints";
import { ServiceError } from "./errors";
import { addCityCost, getCityPrices, removeCityCost, tripAmountToMinor } from "./member-prices";
import type { CityCostRow } from "./pricing-store";
import type { QuoteRow, Role } from "./store";

const alice = randomUUID(); // coordinator
const bob = randomUUID();
const carol = randomUUID();
const eve = randomUUID(); // outsider
const tripId = randomUUID();
const tokyo = randomUUID();
const seoul = randomUUID();

const code = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: unknown) => x);
  return e instanceof ServiceError ? e.code : ((e as Error | null)?.message ?? null);
};

function cost(over: Partial<CityCostRow>): CityCostRow {
  return {
    id: randomUUID(), destinationId: tokyo, category: "lodging", lowMinor: 100, midMinor: 100, highMinor: 100, currency: "USD",
    source: "manual", provider: null, scope: "shared", pricedCheckIn: null, pricedCheckOut: null, fxRate: null, fxDate: null,
    fetchedAt: "2026-12-01T00:00:00Z", expiresAt: null, createdBy: bob, ...over,
  };
}

function fake(userId: string | null, costs: CityCostRow[] = [], quotes: QuoteRow[] = []) {
  const roles: Record<string, Role> = { [alice]: "coordinator", [bob]: "member", [carol]: "member" };
  // Like row-level security: a `mine` row is visible to its author only.
  const visible = <T extends { scope: string; createdBy: string | null }>(rows: T[]) => rows.filter((r) => r.scope === "shared" || r.createdBy === userId);
  return {
    currentUserId: async () => userId,
    getRole: async (t: string, u: string) => (t === tripId ? (roles[u] ?? null) : null),
    getTrip: async () => ({ id: tripId, baseCurrency: "CAD" }),
    listDestinations: async () => [{ id: tokyo }, { id: seoul }],
    listMembers: async () => [
      { userId: alice, role: "coordinator", displayName: "Alice", homeAirport: null },
      { userId: bob, role: "member", displayName: "Bob", homeAirport: null },
    ],
    listCityCosts: async () => visible(costs),
    insertManualCityCost: vi.fn(async (i: Record<string, unknown>) => cost({ ...i, lowMinor: i.amountMinor as number, midMinor: i.amountMinor as number, highMinor: i.amountMinor as number } as Partial<CityCostRow>)),
    deleteCityCost: vi.fn(async () => true),
    listQuotes: async () => visible(quotes),
    insertManualQuote: vi.fn(async (q: Record<string, unknown>) => ({ id: randomUUID(), ...q }) as unknown as QuoteRow),
    deleteQuote: vi.fn(async () => true),
  };
}

const lodging = { tripId, destinationId: tokyo, category: "lodging", amountMinor: 120000 };

describe("addCityCost", () => {
  it("defaults lodging to shared and daily spend to mine, in the trip currency, authored by the caller", async () => {
    const s = fake(bob);
    await addCityCost(s as never, lodging);
    await addCityCost(s as never, { ...lodging, category: "daily_spend", amountMinor: 9000 });
    expect(s.insertManualCityCost.mock.calls[0]?.[0]).toMatchObject({ scope: "shared", currency: "CAD", createdBy: bob, category: "lodging" });
    expect(s.insertManualCityCost.mock.calls[1]?.[0]).toMatchObject({ scope: "mine", category: "daily_spend" });
  });

  it("lets the member switch the scope and keeps stay dates for lodging", async () => {
    const s = fake(bob);
    await addCityCost(s as never, { ...lodging, scope: "mine", checkIn: "2027-03-01", checkOut: "2027-03-04" });
    expect(s.insertManualCityCost.mock.calls[0]?.[0]).toMatchObject({ scope: "mine", pricedCheckIn: "2027-03-01", pricedCheckOut: "2027-03-04" });
  });

  it("rejects bad amounts, scopes, dates and claims a client could add", async () => {
    const s = fake(bob);
    for (const bad of [
      { ...lodging, amountMinor: 0 },
      { ...lodging, amountMinor: -5 },
      { ...lodging, amountMinor: 1.5 },
      { ...lodging, scope: "everyone" },
      { ...lodging, category: "flights" },
      { ...lodging, checkIn: "2027-03-01" },
      { ...lodging, checkIn: "2027-03-04", checkOut: "2027-03-01" },
      { ...lodging, category: "daily_spend", checkIn: "2027-03-01", checkOut: "2027-03-04" },
      { ...lodging, currency: "USD" },
      { ...lodging, source: "live" },
      { ...lodging, createdBy: alice },
      { ...lodging, destinationId: "not-a-uuid" },
    ]) {
      expect(await code(addCityCost(s as never, bad))).toBe("invalid_input");
    }
    expect(s.insertManualCityCost).not.toHaveBeenCalled();
  });

  it("refuses outsiders and signed-out callers, and cities outside the trip", async () => {
    expect(await code(addCityCost(fake(eve) as never, lodging))).toBe("not_found");
    expect(await code(addCityCost(fake(null) as never, lodging))).toBe("unauthenticated");
    expect(await code(addCityCost(fake(bob) as never, { ...lodging, destinationId: randomUUID() }))).toBe("not_found");
  });
});

describe("removeCityCost", () => {
  const shared = cost({ scope: "shared", createdBy: bob });
  const mine = cost({ scope: "mine", createdBy: bob });
  const live = cost({ source: "live", createdBy: null });

  it("lets the author remove their own shared and private entries", async () => {
    const s = fake(bob, [shared, mine]);
    expect(await code(removeCityCost(s as never, { tripId, costId: shared.id }))).toBeNull();
    expect(await code(removeCityCost(s as never, { tripId, costId: mine.id }))).toBeNull();
    expect(s.deleteCityCost).toHaveBeenCalledTimes(2);
  });

  it("lets the coordinator remove a shared entry but never another member's private one", async () => {
    const s = fake(alice, [shared, mine]);
    expect(await code(removeCityCost(s as never, { tripId, costId: shared.id }))).toBeNull();
    expect(await code(removeCityCost(s as never, { tripId, costId: mine.id }))).toBe("not_found");
    expect(s.deleteCityCost).toHaveBeenCalledTimes(1);
  });

  it("refuses another member, outsiders and signed-out callers", async () => {
    const s = fake(carol, [shared, mine]);
    expect(await code(removeCityCost(s as never, { tripId, costId: shared.id }))).toBe("forbidden");
    expect(await code(removeCityCost(s as never, { tripId, costId: mine.id }))).toBe("not_found");
    expect(await code(removeCityCost(fake(eve, [shared]) as never, { tripId, costId: shared.id }))).toBe("not_found");
    expect(await code(removeCityCost(fake(null, [shared]) as never, { tripId, costId: shared.id }))).toBe("unauthenticated");
    expect(s.deleteCityCost).not.toHaveBeenCalled();
  });

  it("never removes a machine-priced row, even for the coordinator", async () => {
    const s = fake(alice, [live]);
    expect(await code(removeCityCost(s as never, { tripId, costId: live.id }))).toBe("not_found");
    expect(s.deleteCityCost).not.toHaveBeenCalled();
  });
});

describe("getCityPrices", () => {
  it("shows shared entries with author name and date, hides other members' private ones, and flags what the viewer may remove", async () => {
    const bobShared = cost({ scope: "shared", createdBy: bob });
    const bobMine = cost({ scope: "mine", createdBy: bob });
    const aliceMine = cost({ scope: "mine", createdBy: alice, category: "daily_spend" });
    const otherCity = cost({ destinationId: seoul });
    const machine = cost({ source: "live", createdBy: null });
    const all = [bobShared, bobMine, aliceMine, otherCity, machine];

    const forAlice = await getCityPrices(fake(alice, all) as never, { tripId, destinationId: tokyo });
    expect(forAlice.map((e) => e.id).sort()).toEqual([bobShared.id, aliceMine.id].sort());
    expect(forAlice.find((e) => e.id === bobShared.id)).toMatchObject({ authorName: "Bob", addedAt: "2026-12-01T00:00:00Z", canRemove: true });

    const forCarol = await getCityPrices(fake(carol, all) as never, { tripId, destinationId: tokyo });
    expect(forCarol.map((e) => e.id)).toEqual([bobShared.id]);
    expect(forCarol[0]?.canRemove).toBe(false);
  });
});

describe("member leg and fare prices", () => {
  const leg = { tripId, kind: "leg", mode: "flight", fromDestinationId: tokyo, toDestinationId: seoul, durationMinutes: 150, amountMinor: 20000, currency: "USD" };

  it("lets any member add one, defaulting to mine, authored by the caller", async () => {
    const s = fake(bob);
    await addManualQuote(s as never, leg);
    expect(s.insertManualQuote.mock.calls[0]?.[0]).toMatchObject({ createdBy: bob, scope: "mine" });
    await addManualQuote(s as never, { ...leg, scope: "shared" });
    expect(s.insertManualQuote.mock.calls[1]?.[0]).toMatchObject({ scope: "shared" });
    expect(await code(addManualQuote(fake(eve) as never, leg))).toBe("not_found");
    expect(await code(addManualQuote(s as never, { ...leg, scope: "all" }))).toBe("invalid_input");
  });

  const quote = (over: Partial<QuoteRow>) => ({ id: randomUUID(), source: "manual", scope: "shared", createdBy: bob, ...over }) as QuoteRow;

  it("lets the author or the coordinator remove, by the same rule as city costs", async () => {
    const shared = quote({});
    const mine = quote({ scope: "mine" });
    const live = quote({ source: "live", createdBy: null });
    expect(await code(removeQuote(fake(bob, [], [shared, mine]) as never, { tripId, quoteId: mine.id }))).toBeNull();
    expect(await code(removeQuote(fake(alice, [], [shared, mine]) as never, { tripId, quoteId: shared.id }))).toBeNull();
    expect(await code(removeQuote(fake(alice, [], [shared, mine]) as never, { tripId, quoteId: mine.id }))).toBe("not_found");
    expect(await code(removeQuote(fake(carol, [], [shared]) as never, { tripId, quoteId: shared.id }))).toBe("forbidden");
    expect(await code(removeQuote(fake(alice, [], [live]) as never, { tripId, quoteId: live.id }))).toBe("not_found");
  });
});

describe("tripAmountToMinor", () => {
  it("reads a typed amount in the trip currency and refuses junk", async () => {
    const s = fake(bob) as never;
    expect(await tripAmountToMinor(s, tripId, "1,200.50")).toBe(120050);
    for (const bad of ["", "0", "-5", "12.345", "abc", 5, null]) expect(await code(tripAmountToMinor(s, tripId, bad))).toBe("invalid_input");
    expect(await code(tripAmountToMinor(fake(eve) as never, tripId, "10"))).toBe("not_found");
  });
});
