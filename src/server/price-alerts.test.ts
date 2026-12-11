import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { EngineSnapshot } from "./engine-input";
import {
  buildPriceAlerts,
  captureCosts,
  diffCosts,
  formatAlertLines,
  groupAlertsForBell,
  withPriceAlerts,
  type CostSnapshot,
} from "./price-alerts";
import type { CityCostRow } from "./pricing-store";
import type { QuoteRow } from "./store";

const NOW = new Date("2026-11-10T12:00:00Z");
const alice = "00000000-0000-4000-8000-00000000000a";
const bob = "00000000-0000-4000-8000-00000000000b";
const tokyo = "10000000-0000-4000-8000-000000000001";
const seoul = "10000000-0000-4000-8000-000000000002";

const snap = (routeMinor: number, itemMinor = 10_000): CostSnapshot => ({
  currency: "USD",
  routes: { r1: { label: "Tokyo, Seoul", totalMinor: routeMinor } },
  items: { "city:tokyo:lodging": { label: "Tokyo hotel", subject: "city_cost", minor: itemMinor } },
});

describe("diffCosts thresholds", () => {
  it("flags a route rise of exactly 10 percent, not 9.9", () => {
    expect(diffCosts(snap(100_000), snap(110_000)).filter((c) => c.subject === "route")).toHaveLength(1);
    expect(diffCosts(snap(100_000), snap(109_999)).filter((c) => c.subject === "route")).toHaveLength(0);
  });

  it("flags a route rise of exactly 100 in the trip currency even under 10 percent", () => {
    // 2,000,000 minor is 20,000.00; 10,000 minor is 100.00 and only 0.5 percent
    expect(diffCosts(snap(2_000_000), snap(2_010_000)).filter((c) => c.subject === "route")).toHaveLength(1);
    expect(diffCosts(snap(2_000_000), snap(2_009_999)).filter((c) => c.subject === "route")).toHaveLength(0);
  });

  it("uses the currency's minor unit for the absolute threshold (JPY has none)", () => {
    const jpy = (n: number): CostSnapshot => ({ currency: "JPY", routes: { r1: { label: "x", totalMinor: n } }, items: {} });
    expect(diffCosts(jpy(2_000_000), jpy(2_000_100))).toHaveLength(1);
    expect(diffCosts(jpy(2_000_000), jpy(2_000_099))).toHaveLength(0);
  });

  it("flags a single item at exactly 20 percent, not 19.9", () => {
    expect(diffCosts(snap(100_000, 10_000), snap(100_000, 12_000)).filter((c) => c.subject === "city_cost")).toHaveLength(1);
    expect(diffCosts(snap(100_000, 10_000), snap(100_000, 11_999)).filter((c) => c.subject === "city_cost")).toHaveLength(0);
  });

  it("marks falls of the same size as drops", () => {
    const [route] = diffCosts(snap(110_000), snap(100_000));
    expect(route).toMatchObject({ direction: "drop", oldMinor: 110_000, newMinor: 100_000 });
    const [item] = diffCosts(snap(100_000, 12_500), snap(100_000, 10_000));
    expect(item).toMatchObject({ direction: "drop", subject: "city_cost" });
  });

  it("ignores routes and items present on one side only, and zero baselines for percent", () => {
    const after: CostSnapshot = { currency: "USD", routes: { other: { label: "o", totalMinor: 999_999 } }, items: {} };
    expect(diffCosts(snap(100_000), after)).toEqual([]);
    expect(diffCosts(snap(100_000, 0), snap(100_000, 5_000))).toEqual([]);
  });
});

function cost(over: Partial<CityCostRow>): CityCostRow {
  return {
    id: randomUUID(), destinationId: tokyo, category: "lodging", lowMinor: 8000, midMinor: 12000, highMinor: 18000, currency: "USD", source: "live",
    provider: "serpapi_google_hotels", scope: "shared", pricedCheckIn: null, pricedCheckOut: null, fxRate: null, fxDate: null,
    fetchedAt: "2026-11-09T00:00:00Z", expiresAt: "2026-11-30T00:00:00Z", createdBy: null, ...over,
  };
}
const base = (): CityCostRow[] =>
  [tokyo, seoul].flatMap((d) => [
    cost({ destinationId: d, category: "lodging" }),
    cost({ destinationId: d, category: "daily_spend", lowMinor: 2000, midMinor: 3000, highMinor: 5000, source: "estimate", provider: "claude" }),
  ]);
function q(from: string | null, to: string | null, amountMinor: number, fetchedAt = "2026-11-09T00:00:00Z"): QuoteRow {
  return {
    id: randomUUID(), kind: "leg", mode: "flight", fromDestinationId: from, toDestinationId: to, returnFromDestinationId: null, originAirport: null, destinationAirport: null,
    durationMinutes: 150, returnMinutes: null, amountMinor, currency: "USD", adults: 1, source: "live", scope: "shared", provider: "serpapi", fetchedAt, expiresAt: "2026-11-30T00:00:00Z", createdBy: null,
  };
}
const flights = (): QuoteRow[] => [q(null, tokyo, 90_000), q(null, seoul, 90_000), q(tokyo, null, 90_000), q(seoul, null, 90_000), q(tokyo, seoul, 20_000), q(seoul, tokyo, 20_000)];

function trip(cityCosts: CityCostRow[], quotes: QuoteRow[] = flights()): EngineSnapshot {
  return {
    trip: { id: randomUUID(), name: "Asia", startDate: "2027-03-01", endDate: "2027-03-11", status: "planning", groupTargetMinor: null, baseCurrency: "USD", stage: "suggest_and_rate" },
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
    preferences: [],
    quotes,
    cityCosts,
  };
}
/** A refresh adds newer machine rows beside the old ones. Stored lodging is a room rate; with two members each pays half, so the per-person price is `tokyoHotelMid`. */
const refreshed = (rows: CityCostRow[], tokyoHotelMid: number): CityCostRow[] => [
  ...rows,
  cost({ destinationId: tokyo, category: "lodging", lowMinor: 12000, midMinor: tokyoHotelMid * 2, highMinor: tokyoHotelMid * 2 + 6000, fetchedAt: "2026-11-10T06:00:00Z" }),
];

describe("shielding by the member's own entry", () => {
  const mineTokyoHotel = cost({ destinationId: tokyo, category: "lodging", lowMinor: 6000, midMinor: 6000, highMinor: 6000, source: "manual", scope: "mine", provider: null, createdBy: bob, fetchedAt: "2026-11-09T12:00:00Z", expiresAt: null });

  it("alerts a member on a shared hotel jump but not the member who entered their own price for it", () => {
    const before = captureCosts(trip([...base(), mineTokyoHotel]), NOW);
    const after = captureCosts(trip(refreshed([...base(), mineTokyoHotel], 12_000)), NOW);
    const aliceItems = diffCosts(before.get(alice)!, after.get(alice)!).filter((c) => c.subject === "city_cost");
    const bobItems = diffCosts(before.get(bob)!, after.get(bob)!).filter((c) => c.subject === "city_cost");
    expect(aliceItems.map((c) => c.label)).toEqual(["Tokyo hotel"]);
    expect(aliceItems[0]).toMatchObject({ direction: "rise", oldMinor: 6000, newMinor: 12_000 });
    expect(bobItems).toEqual([]);
    // and the route total does not move for Bob
    expect(diffCosts(before.get(bob)!, after.get(bob)!)).toEqual([]);
  });

  it("gives every member a snapshot with routes", () => {
    const s = captureCosts(trip(base()), NOW);
    expect([...s.keys()].sort()).toEqual([alice, bob].sort());
    expect(Object.keys(s.get(alice)!.routes).length).toBeGreaterThan(0);
  });
});

describe("buildPriceAlerts", () => {
  it("writes one row per change per affected member, all tied to the one refresh", () => {
    const before = captureCosts(trip(base()), NOW);
    const after = captureCosts(trip(refreshed(base(), 12_000)), NOW);
    const rows = buildPriceAlerts({ tripId: "t", runId: "run-1", pricedAt: "2026-11-10T06:00:00Z", before, after });
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.pricingRunId))).toEqual(new Set(["run-1"]));
    expect(new Set(rows.map((r) => r.userId))).toEqual(new Set([alice, bob]));
    expect(rows.every((r) => r.tripId === "t" && r.pricedAt === "2026-11-10T06:00:00Z" && r.currency === "USD")).toBe(true);
    expect(rows.some((r) => r.subject === "route")).toBe(true);
  });

  it("writes nothing when nothing moved or there was no earlier run", () => {
    const s = captureCosts(trip(base()), NOW);
    expect(buildPriceAlerts({ tripId: "t", runId: "r", pricedAt: "x", before: s, after: s })).toEqual([]);
    expect(buildPriceAlerts({ tripId: "t", runId: "r", pricedAt: "x", before: new Map(), after: s })).toEqual([]);
  });
});

describe("formatAlertLines", () => {
  it("states old and new amounts, the percentage and direction without free text", () => {
    const [line] = formatAlertLines([{ direction: "rise", subject: "route", label: "Tokyo, Seoul", oldMinor: 100_000, newMinor: 112_000, currency: "USD" }]);
    expect(line).toMatch(/^Route Tokyo, Seoul rose /);
    expect(line).toContain("12%");
    expect(line).toContain("$1,000.00");
    expect(line).toContain("$1,120.00");
  });
});

describe("flights and the bell", () => {
  it("flags a single flight rising 20 percent", () => {
    const before = captureCosts(trip(base()), NOW).get(alice)!;
    const after = captureCosts(trip(base(), [...flights(), q(tokyo, seoul, 24_000, "2026-11-10T06:00:00Z")]), NOW).get(alice)!;
    const flight = diffCosts(before, after).filter((c) => c.subject === "flight");
    expect(flight).toHaveLength(1);
    expect(flight[0]).toMatchObject({ label: "Tokyo to Seoul flight", oldMinor: 20_000, newMinor: 24_000, direction: "rise" });
  });

  it("collapses one refresh into one bell entry, unread until every row is read", () => {
    const row = (id: string, run: string, readAt: string | null, pricedAt: string) => ({
      id, tripId: "t", userId: alice, pricingRunId: run, direction: "rise" as const, subject: "city_cost" as const, label: "Tokyo hotel",
      oldMinor: 10_000, newMinor: 13_000, currency: "USD", pricedAt, readAt, createdAt: pricedAt,
    });
    const entries = groupAlertsForBell([
      row("a", "run-2", null, "2026-12-11T06:00:00Z"),
      row("b", "run-2", "2026-12-11T07:00:00Z", "2026-12-11T06:00:00Z"),
      row("c", "run-1", "2026-12-10T07:00:00Z", "2026-12-10T06:00:00Z"),
    ]);
    expect(entries.map((e) => [e.ids, e.unread, e.when])).toEqual([
      [["a", "b"], true, "Priced Dec 11"],
      [["c"], false, "Priced Dec 10"],
    ]);
    expect(entries[0]!.text).toContain("Tokyo hotel rose 30%");
  });
});

describe("withPriceAlerts", () => {
  const harness = (statusOf: "succeeded" | "failed" = "succeeded") => {
    let cityCosts = base();
    const inserted: unknown[][] = [];
    const deps = {
      loadSnapshot: async () => trip(cityCosts),
      insert: async (rows: unknown[]) => void inserted.push(rows),
      now: () => NOW,
      log: () => {},
    };
    const run = async () => {
      cityCosts = refreshed(cityCosts, 12_000);
      return { runId: "run-9", status: statusOf };
    };
    return { deps, run, inserted };
  };

  it("compares before and after one run and stores the alerts under that run", async () => {
    const h = harness();
    const out = await withPriceAlerts(h.deps, "t", h.run);
    expect(out.runId).toBe("run-9");
    expect(h.inserted).toHaveLength(1);
    expect((h.inserted[0] as { pricingRunId: string }[]).every((r) => r.pricingRunId === "run-9")).toBe(true);
  });

  it("stores nothing for a failed run", async () => {
    const h = harness("failed");
    await withPriceAlerts(h.deps, "t", h.run);
    expect(h.inserted).toEqual([]);
  });

  it("never lets an alert failure fail the pricing run", async () => {
    const h = harness();
    h.deps.insert = async () => {
      throw new Error("db down");
    };
    await expect(withPriceAlerts(h.deps, "t", h.run)).resolves.toMatchObject({ runId: "run-9" });
  });
});
