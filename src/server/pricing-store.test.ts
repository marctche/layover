import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { ServiceError } from "./errors";
import { createPricingStore } from "./pricing-store";

interface Call {
  table?: string;
  rpc?: string;
  op: string;
  payload?: unknown;
  filters: [string, string, unknown][];
  options?: unknown;
}

/** A recording stand-in for the Supabase query builder. Resolves `result` when awaited. */
function fakeDb(result: { data: unknown; error: { code?: string; message: string } | null }) {
  const calls: Call[] = [];
  const builder = (call: Call): unknown => {
    const b: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad),
    };
    for (const m of ["select", "order", "limit", "single", "maybeSingle"]) b[m] = () => b;
    for (const m of ["eq", "gt", "gte", "lt", "in", "is"]) {
      b[m] = (col: string, val: unknown) => {
        call.filters.push([m, col, val]);
        return b;
      };
    }
    return b;
  };
  const start = (table: string, op: string, payload?: unknown, options?: unknown) => {
    const call: Call = { table, op, payload, filters: [], options };
    calls.push(call);
    return builder(call);
  };
  const db = {
    from: (table: string) => ({
      select: () => start(table, "select"),
      insert: (p: unknown) => start(table, "insert", p),
      upsert: (p: unknown, o?: unknown) => start(table, "upsert", p, o),
      update: (p: unknown) => start(table, "update", p),
      delete: () => start(table, "delete"),
    }),
    rpc: (name: string, args: unknown) => {
      const call: Call = { rpc: name, op: "rpc", payload: args, filters: [] };
      calls.push(call);
      return builder(call);
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}

const COST_ROW = {
  id: "c1",
  destination_id: "d1",
  category: "lodging",
  low_minor: 8000,
  mid_minor: 12000,
  high_minor: 20000,
  currency: "USD",
  source: "live",
  provider: "serpapi",
  scope: "shared",
  priced_check_in: "2027-03-02",
  priced_check_out: "2027-03-05",
  fx_rate: "1.3",
  fx_date: "2026-12-10",
  fetched_at: "2026-12-10T10:00:00Z",
  expires_at: null,
  created_by: null,
};

describe("city costs", () => {
  it("reads rows as typed city costs", async () => {
    const { db } = fakeDb({ data: [COST_ROW], error: null });
    expect(await createPricingStore(db).listCityCosts("t1")).toEqual([
      {
        id: "c1",
        destinationId: "d1",
        category: "lodging",
        lowMinor: 8000,
        midMinor: 12000,
        highMinor: 20000,
        currency: "USD",
        source: "live",
        provider: "serpapi",
        scope: "shared",
        pricedCheckIn: "2027-03-02",
        pricedCheckOut: "2027-03-05",
        fxRate: 1.3,
        fxDate: "2026-12-10",
        fetchedAt: "2026-12-10T10:00:00Z",
        expiresAt: null,
        createdBy: null,
      },
    ]);
  });

  it("writes a manual entry as one number, always as manual", async () => {
    const { db, calls } = fakeDb({ data: { ...COST_ROW, source: "manual", scope: "mine", created_by: "u1" }, error: null });
    const row = await createPricingStore(db).insertManualCityCost({
      tripId: "t1",
      destinationId: "d1",
      category: "lodging",
      amountMinor: 15000,
      currency: "USD",
      scope: "mine",
      pricedCheckIn: null,
      pricedCheckOut: null,
      createdBy: "u1",
    });
    expect(row.scope).toBe("mine");
    expect(calls[0]!).toMatchObject({
      table: "city_costs",
      op: "insert",
      payload: {
        trip_id: "t1",
        low_minor: 15000,
        mid_minor: 15000,
        high_minor: 15000,
        source: "manual",
        scope: "mine",
        created_by: "u1",
      },
    });
  });

  it("deletes by trip and id and reports whether a row went", async () => {
    const gone = fakeDb({ data: [{ id: "c1" }], error: null });
    expect(await createPricingStore(gone.db).deleteCityCost("t1", "c1")).toBe(true);
    expect(gone.calls[0]!.filters).toEqual([
      ["eq", "trip_id", "t1"],
      ["eq", "id", "c1"],
    ]);
    const none = fakeDb({ data: [], error: null });
    expect(await createPricingStore(none.db).deleteCityCost("t1", "c1")).toBe(false);
  });

  it("writes machine rows in bulk with their source metadata", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    await createPricingStore(db).insertPricedCityCosts("t1", [
      {
        destinationId: "d1",
        category: "daily_spend",
        lowMinor: 5000,
        midMinor: 8000,
        highMinor: 12000,
        currency: "USD",
        source: "estimate",
        provider: "claude",
        pricedCheckIn: null,
        pricedCheckOut: null,
        fxRate: null,
        fxDate: null,
        expiresAt: "2027-01-01T00:00:00Z",
      },
    ]);
    expect(calls[0]!.payload).toEqual([
      expect.objectContaining({ trip_id: "t1", destination_id: "d1", source: "estimate", scope: "shared", mid_minor: 8000, expires_at: "2027-01-01T00:00:00Z" }),
    ]);
  });

  it("maps a permission error to forbidden", async () => {
    const { db } = fakeDb({ data: null, error: { code: "42501", message: "denied" } });
    await expect(createPricingStore(db).listCityCosts("t1")).rejects.toMatchObject(new ServiceError("forbidden"));
  });
});

describe("pricing runs", () => {
  const RUN = {
    id: "r1",
    trip_id: "t1",
    status: "running",
    reason: "trip_created",
    searches_used: 3,
    progress: { d1: "done" },
    error: null,
    created_at: "2026-12-10T10:00:00Z",
    started_at: "2026-12-10T10:00:01Z",
    finished_at: null,
  };

  it("creates a queued run and reads it back typed", async () => {
    const { db, calls } = fakeDb({ data: RUN, error: null });
    const run = await createPricingStore(db).createPricingRun({ tripId: "t1", reason: "trip_created", requestedBy: "u1" });
    expect(run).toMatchObject({ id: "r1", status: "running", searchesUsed: 3, progress: { d1: "done" }, finishedAt: null });
    // The first call closes abandoned runs; the second inserts.
    expect(calls[1]!.payload).toEqual({ trip_id: "t1", reason: "trip_created", requested_by: "u1" });
  });

  it("patches status, progress and searches used", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    await createPricingStore(db).updatePricingRun("r1", { status: "partial", searchesUsed: 9, progress: { d1: "done", d2: "missing" }, finishedAt: "2026-12-10T10:01:00Z" });
    expect(calls[0]!).toMatchObject({ op: "update", payload: { status: "partial", searches_used: 9, progress: { d1: "done", d2: "missing" }, finished_at: "2026-12-10T10:01:00Z" } });
    expect(calls[0]!.filters).toEqual([["eq", "id", "r1"]]);
  });

  it("returns null when a trip has no run yet", async () => {
    const { db } = fakeDb({ data: null, error: null });
    expect(await createPricingStore(db).latestPricingRun("t1")).toBeNull();
  });
});

describe("caches", () => {
  it("serves a daily-spend entry and treats a missing one as null", async () => {
    const hit = fakeDb({
      data: { city_key: "jp-tokyo", year: 2027, currency: "USD", low_minor: 5000, mid_minor: 8000, high_minor: 12000, source: "live", provider: "x", fetched_at: "2026-12-01T00:00:00Z", expires_at: null },
      error: null,
    });
    expect(await createPricingStore(hit.db).getDailySpend("jp-tokyo", 2027)).toMatchObject({ cityKey: "jp-tokyo", midMinor: 8000 });
    const miss = fakeDb({ data: null, error: null });
    expect(await createPricingStore(miss.db).getDailySpend("jp-tokyo", 2027)).toBeNull();
  });

  it("upserts the daily-spend entry on city and year", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    await createPricingStore(db).putDailySpend({ cityKey: "jp-tokyo", year: 2027, currency: "USD", lowMinor: 1, midMinor: 2, highMinor: 3, source: "estimate", provider: null, expiresAt: null, sources: ["https://example.com"], model: "m" });
    expect(calls[0]!).toMatchObject({ op: "upsert", options: { onConflict: "city_key,year" } });
  });

  it("ignores an expired provider response", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    expect(await createPricingStore(db).getProviderResponse("a".repeat(64), new Date("2026-12-10T00:00:00Z"))).toBeNull();
    expect(calls[0]!.filters).toContainEqual(["gt", "expires_at", "2026-12-10T00:00:00.000Z"]);
  });

  it("inserts a provider failure into its own table and prunes expired rows", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    await createPricingStore(db).putProviderFailure({ cacheKey: "a".repeat(64), params: { engine: "google_hotels" }, response: '{"error":"x"}', fetchedAt: new Date("2026-12-11T10:00:00Z"), expiresAt: new Date("2026-12-12T10:00:00Z") });
    expect(calls[0]!).toMatchObject({ op: "insert" });
    expect(calls.some((c) => c.op === "delete")).toBe(true);
  });

  it("returns a fresh provider response text", async () => {
    const { db } = fakeDb({ data: { response: '{"a":1}', fetched_at: "2026-12-10T00:00:00Z" }, error: null });
    expect(await createPricingStore(db).getProviderResponse("a".repeat(64), new Date())).toEqual({ text: '{"a":1}', fetchedAt: "2026-12-10T00:00:00Z" });
  });
});

describe("notifications and activity", () => {
  it("stores one alert per member with old and new amounts", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    await createPricingStore(db).insertPriceNotifications([
      { tripId: "t1", userId: "u1", pricingRunId: "r1", direction: "rise", subject: "route", label: "Most Wanted", oldMinor: 100000, newMinor: 125000, currency: "USD", pricedAt: "2026-12-10T10:00:00Z" },
    ]);
    expect(calls[0]!.payload).toEqual([
      { trip_id: "t1", user_id: "u1", pricing_run_id: "r1", direction: "rise", subject: "route", label: "Most Wanted", old_minor: 100000, new_minor: 125000, currency: "USD", priced_at: "2026-12-10T10:00:00Z" },
    ]);
  });

  it("does nothing for an empty alert list", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    await createPricingStore(db).insertPriceNotifications([]);
    expect(calls).toEqual([]);
  });

  it("marks alerts read for the caller's ids", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    await createPricingStore(db).markNotificationsRead(["n1", "n2"], new Date("2026-12-10T00:00:00Z"));
    expect(calls[0]!).toMatchObject({ op: "update", payload: { read_at: "2026-12-10T00:00:00.000Z" } });
    expect(calls[0]!.filters).toEqual([["in", "id", ["n1", "n2"]]]);
  });

  it("touches trip activity through the function", async () => {
    const { db, calls } = fakeDb({ data: null, error: null });
    await createPricingStore(db).touchTripActivity("t1");
    expect(calls[0]!).toMatchObject({ rpc: "touch_trip_activity", payload: { p_trip_id: "t1" } });
  });

  it("lists trips active since a cutoff, before approval", async () => {
    const { db, calls } = fakeDb({ data: [{ id: "t1" }, { id: "t2" }], error: null });
    expect(await createPricingStore(db).listTripsActiveSince(new Date("2026-12-04T00:00:00Z"))).toEqual(["t1", "t2"]);
    expect(calls[0]!.filters).toEqual([
      ["gte", "last_activity_at", "2026-12-04T00:00:00.000Z"],
      ["in", "stage", ["suggest_and_rate", "rank_cities", "compare_routes"]],
    ]);
  });
});
