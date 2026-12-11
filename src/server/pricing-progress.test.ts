import { describe, expect, it, vi } from "vitest";
import { citiesInCountry } from "@/domain/countries/countries";
import { MemoryDb } from "../../tests/helpers/memory-store";
import { ServiceError } from "./errors";
import {
  PRICING_STALE_MS,
  PRICING_WAIT_MS,
  decideProceed,
  getPricingProgress,
  startTripPricing,
  type RunSnapshot,
} from "./pricing-progress";
import type { PricingRunRow } from "./pricing-store";
import { createTripSetup } from "./workspace";

const idOf = (country: string, name: string) => citiesInCountry(country).find((c) => c.name === name)!.id;
const T0 = Date.parse("2026-12-11T10:00:00Z");
const at = (ms: number) => new Date(T0 + ms);

const setupInput = {
  baseCurrency: "USD",
  startDate: "2027-04-06",
  endDate: "2027-04-24",
  departureAirport: "YOW",
  countries: [{ code: "JP", cities: [{ catalogId: idOf("JP", "Tokyo") }, { catalogId: idOf("JP", "Osaka") }] }],
};

function run(over: Partial<PricingRunRow> & { tripId: string }): PricingRunRow {
  return {
    id: "run-1", status: "running", reason: "trip_created", searchesUsed: 0, progress: {}, error: null,
    createdAt: new Date(T0).toISOString(), startedAt: new Date(T0).toISOString(), finishedAt: null, ...over,
  };
}

async function world() {
  const db = new MemoryDb();
  const alice = db.addUser("Alice");
  const eve = db.addUser("Eve Outsider");
  const { tripId } = await createTripSetup(db.as(alice), setupInput);
  const other = await createTripSetup(db.as(eve), setupInput);
  const dest = (t: string, name: string) => db.data(t).destinations.find((d) => d.name.startsWith(name))!.id;
  const runs = new Map<string, PricingRunRow>();
  const store = (user: string | null) => ({ ...db.as(user), latestPricingRun: async (t: string) => runs.get(t) ?? null });
  return { db, alice, eve, tripId, otherTripId: other.tripId, runs, store, tokyo: dest(tripId, "Tokyo"), osaka: dest(tripId, "Osaka"), otherTokyo: dest(other.tripId, "Tokyo") };
}

describe("getPricingProgress", () => {
  it("lists the trip's accepted cities as pending before a run exists", async () => {
    const w = await world();
    const view = await getPricingProgress(w.store(w.alice), { tripId: w.tripId, now: at(1000) });
    expect(view.state).toBe("waiting");
    expect(view.cities.map((c) => [c.name, c.state])).toEqual([["Tokyo", "pending"], ["Osaka", "pending"]]);
    expect(view.proceed).toBe(false);
  });

  it("shows each city as priced only when both of its parts are priced", async () => {
    const w = await world();
    w.runs.set(w.tripId, run({
      tripId: w.tripId,
      progress: { cities: { [w.tokyo]: { lodging: "priced", dailySpend: "priced", notes: [] }, [w.osaka]: { lodging: "priced", dailySpend: "pending", notes: [] } } },
    }));
    const view = await getPricingProgress(w.store(w.alice), { tripId: w.tripId, now: at(5000) });
    expect(view.state).toBe("running");
    expect(Object.fromEntries(view.cities.map((c) => [c.name, c.state]))).toEqual({ Tokyo: "priced", Osaka: "pending" });
    expect(view.stillPricing).toEqual([w.osaka]);
    expect(view.proceed).toBe(false);
    // Cities are priced but the flights run has not reported yet.
    expect(view.flights).toBe("pending");
  });

  it("reports the flights once their counts arrive, and as done when the run is over", async () => {
    const w = await world();
    w.runs.set(w.tripId, run({ tripId: w.tripId, progress: { flights: { priced: 6, missing: 1, notRun: 0 }, cities: {} } }));
    expect((await getPricingProgress(w.store(w.alice), { tripId: w.tripId, now: at(5000) })).flights).toBe("done");
    w.runs.set(w.tripId, run({ tripId: w.tripId, status: "failed", finishedAt: at(9000).toISOString(), progress: {} }));
    expect((await getPricingProgress(w.store(w.alice), { tripId: w.tripId, now: at(10_000) })).flights).toBe("done");
  });

  it("marks unpriced cities missing, not pending, once the run has finished", async () => {
    const w = await world();
    w.runs.set(w.tripId, run({
      tripId: w.tripId, status: "partial", finishedAt: at(9000).toISOString(),
      progress: { cities: { [w.tokyo]: { lodging: "priced", dailySpend: "priced", notes: [] }, [w.osaka]: { lodging: "missing", dailySpend: "not_run", notes: [] } } },
    }));
    const view = await getPricingProgress(w.store(w.alice), { tripId: w.tripId, now: at(10_000) });
    expect(view.state).toBe("done");
    expect(Object.fromEntries(view.cities.map((c) => [c.name, c.state]))).toEqual({ Tokyo: "priced", Osaka: "missing" });
    expect(view.stillPricing).toEqual([]);
    expect(view.proceed).toBe(true);
  });

  it("stops saying still pricing for a run that never finished, such as one whose process died", async () => {
    const w = await world();
    w.runs.set(w.tripId, run({ tripId: w.tripId, status: "running" }));
    const view = await getPricingProgress(w.store(w.alice), { tripId: w.tripId, now: at(PRICING_STALE_MS) });
    expect(view.stillPricing).toEqual([]);
    expect(view.cities.every((c) => c.state === "missing")).toBe(true);
    expect(view.state).toBe("done");
  });

  it("ignores city ids in the run that are not on this trip", async () => {
    const w = await world();
    w.runs.set(w.tripId, run({ tripId: w.tripId, progress: { cities: { [w.otherTokyo]: { lodging: "priced", dailySpend: "priced", notes: [] } } } }));
    const view = await getPricingProgress(w.store(w.alice), { tripId: w.tripId, now: at(1000) });
    expect(view.cities.map((c) => c.id).sort()).toEqual([w.tokyo, w.osaka].sort());
    expect(view.cities.every((c) => c.state === "pending")).toBe(true);
  });

  it("returns nothing from another trip's run or cities", async () => {
    const w = await world();
    w.runs.set(w.otherTripId, run({ tripId: w.otherTripId, status: "succeeded", finishedAt: at(1).toISOString() }));
    const view = await getPricingProgress(w.store(w.alice), { tripId: w.tripId, now: at(1000) });
    expect(view.state).toBe("waiting");
    expect(JSON.stringify(view)).not.toContain(w.otherTokyo);
  });

  it("refuses a non-member as not found and an anonymous caller as unauthenticated", async () => {
    const w = await world();
    const code = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) instanceof ServiceError ? "svc" : "other";
    await expect(getPricingProgress(w.store(w.eve), { tripId: w.tripId, now: at(0) })).rejects.toMatchObject({ code: "not_found" });
    await expect(getPricingProgress(w.store(null), { tripId: w.tripId, now: at(0) })).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(getPricingProgress(w.store(w.alice), { tripId: "not-a-uuid", now: at(0) })).rejects.toMatchObject({ code: "invalid_input" });
    expect(await code(getPricingProgress(w.store(w.eve), { tripId: w.tripId, now: at(0) }))).toBe("svc");
  });

  it("lets a member who joined later read the same progress", async () => {
    const w = await world();
    const bob = w.db.addUser("Bob");
    w.db.addMember(w.tripId, bob);
    const view = await getPricingProgress(w.store(bob), { tripId: w.tripId, now: at(0) });
    expect(view.cities).toHaveLength(2);
  });
});

describe("decideProceed", () => {
  const snap = (status: RunSnapshot["status"], ageMs: number): RunSnapshot => ({ status, createdAt: new Date(T0).toISOString(), now: at(ageMs) });

  it("waits while a run is queued or running and under the limit", () => {
    expect(decideProceed(snap("queued", 0))).toEqual({ proceed: false, reason: null });
    expect(decideProceed(snap("running", PRICING_WAIT_MS - 1))).toEqual({ proceed: false, reason: null });
  });

  it("proceeds at the limit, whatever the run is doing", () => {
    expect(decideProceed(snap("running", PRICING_WAIT_MS))).toEqual({ proceed: true, reason: "timeout" });
    expect(decideProceed(snap("queued", PRICING_WAIT_MS + 5000))).toEqual({ proceed: true, reason: "timeout" });
  });

  it.each(["succeeded", "partial", "failed"] as const)("proceeds as soon as the run is %s", (status) => {
    expect(decideProceed(snap(status, 2000))).toEqual({ proceed: true, reason: "done" });
  });

  it("waits when there is no run yet; the page's own timer covers a run that never appears", () => {
    expect(decideProceed({ status: null, createdAt: null, now: at(PRICING_WAIT_MS * 3) })).toEqual({ proceed: false, reason: null });
  });
});

describe("startTripPricing", () => {
  it("starts a trip_created run for the creator", async () => {
    const price = vi.fn().mockResolvedValue({ status: "succeeded" });
    await startTripPricing({ tripId: "t1", userId: "u1" }, { price, log: vi.fn() });
    expect(price).toHaveBeenCalledWith({ tripId: "t1", reason: "trip_created", requestedBy: "u1" });
  });

  it("never throws when pricing fails, and logs without the secret", async () => {
    const log = vi.fn();
    const price = vi.fn().mockRejectedValue(new Error("boom"));
    await expect(startTripPricing({ tripId: "t1", userId: "u1" }, { price, log })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).toContain("t1");
  });

  it("survives a pricing function that throws synchronously", async () => {
    const price = vi.fn(() => { throw new Error("sync"); });
    await expect(startTripPricing({ tripId: "t1", userId: "u1" }, { price: price as never, log: vi.fn() })).resolves.toBeUndefined();
  });
});
