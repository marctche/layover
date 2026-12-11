import { describe, expect, it, vi } from "vitest";
import { citiesInCountry } from "@/domain/countries/countries";
import { MemoryDb } from "../../tests/helpers/memory-store";
import { ServiceError } from "./errors";
import {
  ACTIVE_WINDOW_MS,
  MANUAL_REFRESH_COOLDOWN_MS,
  authorizeCron,
  authorizeManualRefresh,
  countsAgainstLimit,
  latestRunStatus,
  refreshPanel,
  runScheduledRefresh,
  selectScheduledTrips,
} from "./pricing-refresh";
import type { PricingRunRow } from "./pricing-store";
import { createTripSetup } from "./workspace";

const NOW = new Date("2026-12-11T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const H = 3_600_000;

describe("selectScheduledTrips", () => {
  it("puts never-priced trips first, then the oldest priced, ties by id", () => {
    const picked = selectScheduledTrips({
      activeTripIds: ["c", "b", "a", "d"],
      lastPricedAt: new Map([["a", ago(5 * H)], ["b", ago(30 * H)], ["c", ago(5 * H)]]),
    });
    expect(picked).toEqual(["d", "b", "a", "c"]);
  });

  it("returns nothing when no trip is active", () => {
    expect(selectScheduledTrips({ activeTripIds: [], lastPricedAt: new Map() })).toEqual([]);
  });
});

describe("runScheduledRefresh", () => {
  const base = (over: Partial<Parameters<typeof runScheduledRefresh>[0]> = {}) => {
    const priced: string[] = [];
    const deps: Parameters<typeof runScheduledRefresh>[0] = {
      store: {
        listTripsActiveSince: vi.fn(async () => ["new", "old", "mid"]),
        lastPricedByTrip: async () => new Map([["old", ago(40 * H)], ["mid", ago(10 * H)]]),
        searchesUsedSince: async () => 0,
        latestPricingRun: async () => null,
      },
      price: async (i) => void priced.push(i.tripId),
      caps: { perTrip: 40, globalDaily: 200 },
      now: () => NOW,
      deadlineMs: 1_000_000,
      ...over,
    };
    return { deps, priced };
  };

  it("asks for trips active in the last 6 days and prices them oldest first with reason scheduled", async () => {
    const { deps, priced } = base();
    const calls: unknown[] = [];
    deps.price = async (i) => void (priced.push(i.tripId), calls.push(i));
    const res = await runScheduledRefresh(deps);
    expect(deps.store.listTripsActiveSince).toHaveBeenCalledWith(new Date(NOW.getTime() - ACTIVE_WINDOW_MS));
    expect(ACTIVE_WINDOW_MS).toBe(6 * 24 * H);
    expect(priced).toEqual(["new", "old", "mid"]);
    expect(calls[0]).toMatchObject({ reason: "scheduled", requestedBy: null });
    expect(res).toMatchObject({ priced: 3, stopped: null });
  });

  it("stops once the daily search cap is spent", async () => {
    let used = 0;
    const { deps, priced } = base({ caps: { perTrip: 40, globalDaily: 100 } });
    deps.store.searchesUsedSince = async () => used;
    deps.price = async (i) => {
      priced.push(i.tripId);
      used += 60;
    };
    const res = await runScheduledRefresh(deps);
    expect(priced).toEqual(["new", "old"]);
    expect(res).toMatchObject({ priced: 2, stopped: "cap" });
  });

  it("counts the cap from the start of the UTC day", async () => {
    const { deps } = base();
    const since = vi.fn(async () => 0);
    deps.store.searchesUsedSince = since;
    await runScheduledRefresh(deps);
    expect(since).toHaveBeenCalledWith(new Date("2026-12-11T00:00:00Z"));
  });

  it("skips a trip whose last run is still going, and carries on past a failure", async () => {
    const { deps, priced } = base();
    deps.store.latestPricingRun = async (t) =>
      t === "old" ? ({ status: "running", createdAt: ago(60_000) } as PricingRunRow) : null;
    deps.price = async (i) => {
      if (i.tripId === "new") throw new Error("boom");
      priced.push(i.tripId);
    };
    const res = await runScheduledRefresh(deps);
    expect(priced).toEqual(["mid"]);
    expect(res).toMatchObject({ priced: 1, failed: 1, skipped: 1 });
  });

  it("stops starting trips after the time budget", async () => {
    let clock = NOW.getTime();
    const { deps, priced } = base({ deadlineMs: 5_000 });
    deps.now = () => new Date(clock);
    deps.price = async (i) => {
      priced.push(i.tripId);
      clock += 4_000;
    };
    const res = await runScheduledRefresh(deps);
    expect(priced).toEqual(["new", "old"]);
    expect(res.stopped).toBe("time");
  });
});

describe("authorizeCron", () => {
  it("accepts only the exact bearer secret, and nothing when none is configured", () => {
    expect(authorizeCron("Bearer s3cret", "s3cret")).toBe(true);
    expect(authorizeCron("Bearer s3creT", "s3cret")).toBe(false);
    expect(authorizeCron(null, "s3cret")).toBe(false);
    expect(authorizeCron("Bearer ", "")).toBe(false);
    expect(authorizeCron("Bearer undefined", undefined)).toBe(false);
  });
});

const idOf = (country: string, name: string) => citiesInCountry(country).find((c) => c.name === name)!.id;
const setupInput = {
  baseCurrency: "USD", startDate: "2027-04-06", endDate: "2027-04-24", departureAirport: "YOW",
  countries: [{ code: "JP", cities: [{ catalogId: idOf("JP", "Tokyo") }, { catalogId: idOf("JP", "Osaka") }] }],
};
const runRow = (over: Partial<PricingRunRow>): PricingRunRow => ({
  id: "r", tripId: "t", status: "succeeded", reason: "manual_refresh", searchesUsed: 0, progress: {}, error: null,
  createdAt: ago(0), startedAt: ago(0), finishedAt: ago(0), ...over,
});

async function world() {
  const db = new MemoryDb();
  const alice = db.addUser("Alice");
  const bob = db.addUser("Bob");
  const eve = db.addUser("Eve");
  const { tripId } = await createTripSetup(db.as(alice), setupInput);
  db.addMember(tripId, bob);
  let latestManual: PricingRunRow | null = null;
  let latest: PricingRunRow | null = null;
  const store = (u: string | null) => ({
    ...db.as(u),
    latestRunWithReason: async () => latestManual,
    latestPricingRun: async () => latest,
  });
  return { db, alice, bob, eve, tripId, store, setManual: (r: PricingRunRow | null) => (latestManual = r), setLatest: (r: PricingRunRow | null) => (latest = r) };
}

describe("authorizeManualRefresh", () => {
  it("lets the coordinator refresh and returns who asked", async () => {
    const w = await world();
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).resolves.toEqual({ tripId: w.tripId, userId: w.alice });
  });

  it("refuses members, outsiders and the signed-out", async () => {
    const w = await world();
    await expect(authorizeManualRefresh(w.store(w.bob), { tripId: w.tripId }, NOW)).rejects.toMatchObject({ code: "forbidden" });
    await expect(authorizeManualRefresh(w.store(w.eve), { tripId: w.tripId }, NOW)).rejects.toMatchObject({ code: "not_found" });
    await expect(authorizeManualRefresh(w.store(null), { tripId: w.tripId }, NOW)).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("rejects a malformed trip id", async () => {
    const w = await world();
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: "nope" }, NOW)).rejects.toBeInstanceOf(ServiceError);
  });

  it("allows a refresh exactly one hour after the last manual one, not a second sooner", async () => {
    const w = await world();
    w.setManual(runRow({ createdAt: ago(MANUAL_REFRESH_COOLDOWN_MS - 1000) }));
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).rejects.toMatchObject({ code: "conflict" });
    w.setManual(runRow({ createdAt: ago(MANUAL_REFRESH_COOLDOWN_MS) }));
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).resolves.toBeTruthy();
  });

  it("does not count a refresh that failed having spent nothing, but counts one that paid", async () => {
    const w = await world();
    w.setManual(runRow({ status: "failed", searchesUsed: 0, createdAt: ago(60_000) }));
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).resolves.toBeTruthy();
    w.setManual(runRow({ status: "failed", searchesUsed: 15, createdAt: ago(60_000) }));
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).rejects.toMatchObject({ code: "conflict" });
    w.setManual(runRow({ status: "partial", createdAt: ago(60_000) }));
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).rejects.toMatchObject({ code: "conflict" });
  });

  it("tells the coordinator how long to wait", async () => {
    const w = await world();
    w.setManual(runRow({ createdAt: ago(20 * 60_000) }));
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).rejects.toThrow(/40 minutes/);
  });

  it("is not blocked by scheduled runs, but is while a run is still going", async () => {
    const w = await world();
    w.setLatest(runRow({ reason: "scheduled", createdAt: ago(60_000) }));
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).resolves.toBeTruthy();
    w.setLatest(runRow({ status: "running", finishedAt: null, createdAt: ago(60_000) }));
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).rejects.toMatchObject({ code: "conflict" });
    // an abandoned run (15 minutes) no longer blocks
    w.setLatest(runRow({ status: "running", finishedAt: null, createdAt: ago(16 * 60_000) }));
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).resolves.toBeTruthy();
  });

  it("refuses once the trip is approved", async () => {
    const w = await world();
    w.db.data(w.tripId).trip.stage = "approved";
    await expect(authorizeManualRefresh(w.store(w.alice), { tripId: w.tripId }, NOW)).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("countsAgainstLimit", () => {
  it("skips only a failed run that spent nothing", () => {
    expect(countsAgainstLimit(null)).toBe(false);
    expect(countsAgainstLimit(runRow({ status: "failed", searchesUsed: 0 }))).toBe(false);
    expect(countsAgainstLimit(runRow({ status: "failed", searchesUsed: 2 }))).toBe(true);
    expect(countsAgainstLimit(runRow({ status: "succeeded" }))).toBe(true);
    expect(countsAgainstLimit(runRow({ status: "running" }))).toBe(true);
  });
});

describe("runScheduledRefresh when a run starts in between", () => {
  it("counts a trip whose run was started by someone else as skipped, not failed", async () => {
    const { PricingRunActiveError } = await import("./pricing-store");
    const result = await runScheduledRefresh({
      store: { listTripsActiveSince: async () => ["a"], lastPricedByTrip: async () => new Map(), searchesUsedSince: async () => 0, latestPricingRun: async () => null },
      price: async () => {
        throw new PricingRunActiveError("a");
      },
      caps: { perTrip: 40, globalDaily: 200 },
      now: () => NOW,
      deadlineMs: 1000,
    });
    expect(result).toMatchObject({ priced: 0, failed: 0, skipped: 1 });
  });
});

describe("latestRunStatus", () => {
  it("shows members the latest run and refuses outsiders", async () => {
    const w = await world();
    w.setLatest(runRow({ id: "r9", status: "failed" }));
    await expect(latestRunStatus(w.store(w.bob), w.tripId)).resolves.toEqual({ run: { id: "r9", status: "failed" } });
    await expect(latestRunStatus(w.store(w.eve), w.tripId)).rejects.toMatchObject({ code: "not_found" });
  });

  it("says so when a search limit, not a provider failure, left a failed run with nothing", async () => {
    const w = await world();
    w.setLatest(runRow({ id: "r10", status: "failed", progress: { capReached: "daily", flights: { priced: 0, missing: 0, notRun: 17 } } }));
    const out = await latestRunStatus(w.store(w.bob), w.tripId);
    expect(out.run).toMatchObject({ id: "r10", status: "failed", limit: expect.stringMatching(/^Daily search limit reached/) });
    w.setLatest(runRow({ id: "r11", status: "failed", progress: { capReached: "trip" } }));
    expect((await latestRunStatus(w.store(w.bob), w.tripId)).run?.limit).toMatch(/^Search limit for this trip/);
  });
});

describe("refreshPanel", () => {
  it("offers the button to the coordinator only, and only outside the hourly limit", () => {
    const lastPricedAt = ago(2 * H);
    expect(refreshPanel({ isCoordinator: true, lastPricedAt, lastManualAt: null, now: NOW })).toEqual({ lastPricedAt, canRefresh: true, availableAt: null, running: false });
    expect(refreshPanel({ isCoordinator: false, lastPricedAt, lastManualAt: null, now: NOW })).toEqual({ lastPricedAt, canRefresh: false, availableAt: null, running: false });
    const limited = refreshPanel({ isCoordinator: true, lastPricedAt, lastManualAt: ago(10 * 60_000), now: NOW });
    expect(limited.canRefresh).toBe(false);
    expect(limited.availableAt).toBe(new Date(NOW.getTime() + 50 * 60_000).toISOString());
    expect(refreshPanel({ isCoordinator: true, lastPricedAt, lastManualAt: ago(H), now: NOW }).canRefresh).toBe(true);
  });

  it("offers no refresh to anyone while a run is going", () => {
    const lastPricedAt = ago(2 * H);
    expect(refreshPanel({ isCoordinator: true, lastPricedAt, lastManualAt: null, now: NOW, running: true })).toEqual({ lastPricedAt, canRefresh: false, availableAt: null, running: true });
    expect(refreshPanel({ isCoordinator: true, lastPricedAt, lastManualAt: ago(10 * 60_000), now: NOW, running: true }).availableAt).toBeNull();
  });
});
