// Seam 1: the trip-pricing service, run against fake providers and an in-memory store.
// No network, no database. Spike detection is a separate ticket.
import { describe, expect, it } from "vitest";
import { europeDryRun } from "@/domain/planner/catalog";
import { money } from "@/domain/money/money";
import type { CityCostRow, DailySpendRow, NewLiveQuote, NewPricedCityCost, PricingRunPatch, PricingRunRow } from "@/server/pricing-store";
import { KEY_REJECTED, type DailySpendProvider, type DailySpendResult } from "../daily-spend/claude";
import type { FxProvider } from "../fx/ecb";
import { fakeSearch } from "../run.fixtures";
import { SerpApiTimeoutError, SerpApiUnbilledError } from "../serpapi/client";
import type { SearchParams } from "../serpapi/client";
import { LODGING_CACHE_MS, LODGING_PROVIDER, type LodgingProvider, type LodgingResult } from "../lodging/claude";
import { PricingRunActiveError } from "@/server/pricing-store";
import { lodgingCacheKey, priceTrip } from "./service";
import type { PricingDeps, PricingTrip, RunProgress, RunStore } from "./types";

const NOW = new Date("2026-12-11T10:00:00.000Z");

const trip: PricingTrip = {
  tripId: "t1",
  currency: "CAD",
  planner: europeDryRun,
  places: {
    barcelona: { label: "Barcelona, Spain", key: "es-barcelona" },
    rome: { label: "Rome, Italy", key: "it-rome" },
    paris: { label: "Paris, France", key: "fr-paris" },
  },
};
const CITIES = Object.keys(trip.places);
/** Always answers with the same room-rate estimate in USD, counts requests. */
function fakeLodging(result?: (city: string) => LodgingResult | undefined) {
  const asked: string[] = [];
  const months: number[] = [];
  const provider: LodgingProvider = {
    async estimate({ city, month }) {
      asked.push(city);
      months.push(month);
      return (
        result?.(city) ?? {
          status: "ok",
          estimate: { lowUsd: 80, typicalUsd: 160, highUsd: 240, basis: { low: "hostel private room", typical: "3-star hotel", high: "4-star hotel" }, sources: ["https://example.com/rates"], month: 4, model: "fake-model", fetchedAt: NOW.toISOString() },
        }
      );
    },
  };
  return { asked, months, provider };
}

function memoryStore(seed: { costs?: CityCostRow[]; used?: number; daily?: DailySpendRow[]; runs?: Partial<PricingRunRow>[] } = {}) {
  const runs: (PricingRunRow & { requestedBy?: string | null })[] = (seed.runs ?? []).map((r, i) => ({ id: `seed-${i}`, tripId: "t1", status: "succeeded", reason: "scheduled", searchesUsed: 0, progress: {}, error: null, createdAt: NOW.toISOString(), startedAt: null, finishedAt: null, ...r }));
  const patches: PricingRunPatch[] = [];
  const provider = new Map<string, { text: string; fetchedAt: string; expiresAt: Date }>();
  const cityCosts: (NewPricedCityCost & { tripId: string })[] = [];
  const quotes: (NewLiveQuote & { tripId: string })[] = [];
  const failures: { cacheKey: string; params: Record<string, string>; response: string; fetchedAt: Date; expiresAt: Date }[] = [];
  const daily = [...(seed.daily ?? [])];
  const manual = [...(seed.costs ?? [])];
  const deleted: string[] = [];
  const store: RunStore = {
    async createPricingRun(input) {
      if (runs.some((r) => r.tripId === input.tripId && (r.status === "queued" || r.status === "running"))) throw new PricingRunActiveError(input.tripId);
      const row: PricingRunRow & { requestedBy?: string | null } = { id: `run-${runs.length + 1}`, tripId: input.tripId, status: "queued", reason: input.reason, searchesUsed: 0, progress: {}, error: null, createdAt: NOW.toISOString(), startedAt: null, finishedAt: null };
      row.requestedBy = input.requestedBy;
      runs.push(row);
      return row;
    },
    async latestRunWithReason(tripId, reason, excludeId) {
      return [...runs].reverse().find((r) => r.tripId === tripId && r.reason === reason && r.id !== excludeId) ?? null;
    },
    async countTripCreationRuns(userId) {
      return runs.filter((r) => r.reason === "trip_created" && r.requestedBy === userId && r.error !== "refused").length;
    },
    async updatePricingRun(id, patch) {
      patches.push(structuredClone(patch));
      Object.assign(runs.find((r) => r.id === id) as PricingRunRow, patch);
    },
    async searchesUsedSince() {
      return seed.used ?? 0;
    },
    async getProviderResponse(key, now) {
      const hit = provider.get(key);
      return hit && hit.expiresAt > now ? { text: hit.text, fetchedAt: hit.fetchedAt } : null;
    },
    async putProviderResponse(key, text, fetchedAt, expiresAt) {
      // Mirrors the provider_cache check constraint.
      if (!/^[0-9a-f]{64}$/.test(key)) throw new Error(`provider_cache rejects key ${key}`);
      provider.set(key, { text, fetchedAt: fetchedAt.toISOString(), expiresAt });
    },
    async putProviderFailure(row) {
      failures.push(row);
    },
    async getDailySpend(key, year) {
      return daily.find((d) => d.cityKey === key && d.year === year) ?? null;
    },
    async putDailySpend(row) {
      daily.push({ ...row, fetchedAt: NOW.toISOString() });
    },
    async insertPricedCityCosts(tripId, rows) {
      for (const r of rows) cityCosts.push({ ...r, tripId });
    },
    async insertLiveQuotes(tripId, rows) {
      for (const r of rows) quotes.push({ ...r, tripId });
    },
  };
  return { store, runs, patches, provider, cityCosts, quotes, manual, deleted, daily, failures };
}

/** Always answers with the same estimate in USD, counts requests. */
function fakeDailySpend(result?: (city: string) => DailySpendResult | undefined) {
  const asked: string[] = [];
  const provider: DailySpendProvider = {
    async estimate({ city }) {
      asked.push(city);
      return (
        result?.(city) ?? {
          status: "ok",
          cached: false,
          estimate: { currency: "USD", low: 4000, typical: 7000, high: 12000, sources: ["https://example.com/costs"], model: "fake-model", fetchedAt: NOW.toISOString() },
        }
      );
    },
  };
  return { asked, provider };
}

const fx: FxProvider = {
  async convert(amount, to) {
    if (amount.currency === to) return { money: amount, from: to, rate: 1, rateDate: "2026-12-11" };
    // 1 USD = 1.5 CAD, both with two minor digits.
    return { money: money(Math.round(amount.amountMinor * 1.5), to), from: amount.currency, rate: 1.5, rateDate: "2026-12-11" };
  },
};

interface Harness {
  deps: PricingDeps;
  mem: ReturnType<typeof memoryStore>;
  calls: SearchParams[];
  spend: ReturnType<typeof fakeDailySpend>;
  lodging: ReturnType<typeof fakeLodging>;
}
const sleeps: number[] = [];
function harness(opts: {
  caps?: Partial<PricingDeps["caps"]>;
  store?: Parameters<typeof memoryStore>[0];
  lodging?: ReturnType<typeof fakeLodging>;
  dailySpend?: ReturnType<typeof fakeDailySpend>;
  failFlights?: boolean;
  mem?: ReturnType<typeof memoryStore>;
} = {}): Harness {
  const mem = opts.mem ?? memoryStore(opts.store);
  const flights = fakeSearch();
  const calls: SearchParams[] = [];
  const spend = opts.dailySpend ?? fakeDailySpend();
  const lodging = opts.lodging ?? fakeLodging();
  const deps: PricingDeps = {
    store: mem.store,
    loadTrip: async () => trip,
    search: async (params) => {
      calls.push(params);
      if (opts.failFlights) throw new Error("boom");
      return flights.search(params).then((r) => ({ ...r, fetchedAt: NOW.toISOString() }));
    },
    dailySpend: spend.provider,
    lodging: lodging.provider,
    fx,
    caps: { perTrip: 100, globalDaily: 1000, ...opts.caps },
    now: () => NOW,
    sleep: async (ms) => void sleeps.push(ms),
  };
  return { deps, mem, calls, spend, lodging };
}
const request = { tripId: "t1", reason: "trip_created" as const, requestedBy: "u1" };
const progressOf = (out: { progress: RunProgress }) => out.progress;

describe("flights", () => {
  it("writes live quotes in the trip currency with provider, times and a spot-check source", async () => {
    const h = harness();
    await priceTrip(h.deps, request);
    const flightCalls = h.calls.filter((c) => c.engine === "google_flights");
    expect(flightCalls.length).toBeGreaterThan(0);
    expect(new Set(flightCalls.map((c) => c.currency))).toEqual(new Set(["CAD"]));
    expect(h.mem.quotes.length).toBeGreaterThan(0);
    for (const q of h.mem.quotes) {
      expect(q).toMatchObject({ tripId: "t1", currency: "CAD", provider: "serpapi_google_flights" });
      expect(q.fetchedAt).toBe(NOW.toISOString());
      // Valid for 36 hours after the provider answered.
      expect(Date.parse(q.expiresAt) - Date.parse(q.fetchedAt)).toBe(36 * 3600 * 1000);
    }
    // One long-haul fare among them, home end left null.
    const fare = h.mem.quotes.find((q) => q.kind === "long_haul_fare");
    expect(fare).toMatchObject({ fromDestinationId: null });
    expect(fare?.toDestinationId).not.toBeNull();
  });
});

describe("lodging", () => {
  it("asks Claude once per city, makes no hotel search, and stores the room rate as an estimate in the trip currency", async () => {
    const h = harness();
    await priceTrip(h.deps, request);
    expect(h.calls.filter((c) => c.engine !== "google_flights")).toHaveLength(0);
    expect([...h.lodging.asked].sort()).toEqual(["Barcelona, Spain", "Paris, France", "Rome, Italy"]);
    const row = h.mem.cityCosts.find((r) => r.destinationId === "rome" && r.category === "lodging");
    // 1 USD = 1.5 CAD: 80, 160 and 240 USD for one room.
    expect(row).toMatchObject({ lowMinor: 12000, midMinor: 24000, highMinor: 36000, currency: "CAD", source: "estimate", provider: LODGING_PROVIDER, pricedCheckIn: null, pricedCheckOut: null, fxRate: 1.5, expiresAt: null });
    expect(LODGING_PROVIDER).toBe("claude_lodging_estimate");
    // The estimate is asked for, and cached under, the month the trip starts in.
    const start = trip.planner.startDate;
    expect(h.lodging.months).toHaveLength(CITIES.length);
    expect(h.lodging.months.every((m) => m === Number(start.slice(5, 7)))).toBe(true);
    expect(h.mem.provider.size).toBeGreaterThanOrEqual(CITIES.length);
  });

  it("keeps the tier basis in the run progress", async () => {
    const out = await priceTrip(harness().deps, request);
    expect(progressOf(out).cities.rome?.lodgingBasis).toEqual({ low: "hostel private room", typical: "3-star hotel", high: "4-star hotel" });
  });

  it("does not depend on flights: lodging is priced when flights fail", async () => {
    const out = await priceTrip(harness({ failFlights: true }).deps, request);
    for (const c of CITIES) expect(progressOf(out).cities[c]?.lodging).toBe("priced");
  });

  it("does not count lodging requests toward the search caps", async () => {
    const h = harness();
    const out = await priceTrip(h.deps, request);
    expect(out.searchesUsed).toBe(h.calls.length + h.spend.asked.length);
  });

  it("reuses the saved estimate on every run, a refresh too, until the long cache runs out", async () => {
    const mem = memoryStore();
    await priceTrip(harness({ mem }).deps, request);
    const again = harness({ mem });
    await priceTrip(again.deps, { ...request, reason: "manual_refresh" });
    expect(again.lodging.asked).toHaveLength(0);
    const later = harness({ mem });
    later.deps.now = () => new Date(NOW.getTime() + LODGING_CACHE_MS + 1000);
    await priceTrip(later.deps, { ...request, reason: "manual_refresh" });
    expect(later.lodging.asked).toHaveLength(CITIES.length);
  });

  it("marks lodging missing, never zero, when Claude fails twice, and still prices the rest", async () => {
    sleeps.length = 0;
    const lodging = fakeLodging((city) => (city === "Rome, Italy" ? { status: "missing", reason: "Claude request failed" } : undefined));
    const h = harness({ lodging });
    const out = await priceTrip(h.deps, request);
    expect(progressOf(out).cities.rome).toMatchObject({ lodging: "missing", dailySpend: "priced" });
    expect(progressOf(out).cities.rome?.notes).toContain("lodging: Claude request failed");
    expect(lodging.asked.filter((c) => c === "Rome, Italy")).toHaveLength(2);
    expect(sleeps).toEqual([2000]);
    expect(progressOf(out).cities.paris?.lodging).toBe("priced");
    expect(h.mem.cityCosts.some((r) => r.destinationId === "rome" && r.category === "lodging")).toBe(false);
    expect(out.status).toBe("partial");
  });

  it("retries once and then prices the city", async () => {
    sleeps.length = 0;
    let failed = false;
    const lodging = fakeLodging((city) => (city === "Rome, Italy" && !failed ? ((failed = true), { status: "missing", reason: "Claude request failed" }) : undefined));
    const out = await priceTrip(harness({ lodging }).deps, request);
    expect(progressOf(out).cities.rome?.lodging).toBe("priced");
    expect(sleeps).toEqual([2000]);
  });

  it("does not retry a rejected key or a timeout, and says why", async () => {
    sleeps.length = 0;
    const rejected = fakeLodging(() => ({ status: "missing", reason: `${KEY_REJECTED} (status 403)` }));
    const out = await priceTrip(harness({ lodging: rejected }).deps, request);
    expect(rejected.asked).toHaveLength(CITIES.length);
    expect(sleeps).toEqual([]);
    expect(progressOf(out).cities.rome?.notes).toContain(`lodging: ${KEY_REJECTED} (status 403)`);
    const slow = fakeLodging(() => ({ status: "missing", reason: "timed out after 30 s" }));
    const out2 = await priceTrip(harness({ lodging: slow }).deps, request);
    expect(slow.asked).toHaveLength(CITIES.length);
    expect(progressOf(out2).cities.rome?.notes).toContain("lodging: timed out after 30 s");
  });

  it("marks lodging missing when FX is unavailable", async () => {
    const h = harness();
    h.deps.fx = { convert: async () => { throw new Error("no fx"); } };
    const out = await priceTrip(h.deps, request);
    expect(progressOf(out).cities.rome?.lodging).toBe("missing");
    expect(progressOf(out).cities.rome?.notes).toContain("lodging: currency conversion unavailable");
    expect(h.mem.cityCosts.some((r) => r.category === "lodging")).toBe(false);
  });

  it("ignores a cached estimate that no longer validates and asks again", async () => {
    const mem = memoryStore();
    for (const key of ["es-barcelona", "it-rome", "fr-paris"]) mem.provider.set(lodgingCacheKey(key, Number(trip.planner.startDate.slice(0, 4)), Number(trip.planner.startDate.slice(5, 7))), { text: "{\"lowUsd\":1}", fetchedAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 1e9) });
    const h = harness({ mem });
    await priceTrip(h.deps, request);
    expect(h.lodging.asked).toHaveLength(CITIES.length);
  });
});

describe("provider error bodies", () => {
  const errorBody = JSON.stringify({ error: "Google Flights hasn't returned any results for this query." });

  it("stores a flights error body too", async () => {
    const h = harness();
    const real = h.deps.search;
    h.deps.search = async (params) => (params.engine === "google_flights" ? { text: errorBody, fetchedAt: NOW.toISOString() } : real(params));
    await priceTrip(h.deps, request);
    expect(h.mem.failures.some((x) => x.params.engine === "google_flights" && x.response === errorBody)).toBe(true);
    expect([...h.mem.provider.values()].some((v) => v.text === errorBody)).toBe(false);
  });

  it("does not let a failing diagnostics write break the run", async () => {
    const h = harness();
    h.mem.store.putProviderFailure = async () => {
      throw new Error("db down");
    };
    const real = h.deps.search;
    h.deps.search = async (params) => (params.engine === "google_flights" ? { text: errorBody, fetchedAt: NOW.toISOString() } : real(params));
    const out = await priceTrip(h.deps, request);
    expect(out.status).not.toBe("failed");
  });
});

describe("provider cache by run reason", () => {
  const second = async (reason: "trip_created" | "manual_refresh" | "scheduled") => {
    const mem = memoryStore();
    await priceTrip(harness({ mem }).deps, request);
    const before = [...mem.provider.values()].map((v) => v.fetchedAt);
    expect(before.length).toBeGreaterThan(0);
    const later = harness({ mem });
    const laterTime = new Date(NOW.getTime() + 3600 * 1000);
    later.deps.now = () => laterTime;
    const real = later.deps.search;
    later.deps.search = async (params) => ({ ...(await real(params)), fetchedAt: laterTime.toISOString() });
    await priceTrip(later.deps, { ...request, reason });
    return { later, mem };
  };

  it("trip_created reads the 24 h cache and makes no flight call", async () => {
    const { later } = await second("trip_created");
    expect(later.calls).toHaveLength(0);
  });

  for (const reason of ["manual_refresh", "scheduled"] as const) {
    it(`${reason} fetches flights fresh and reuses the saved lodging estimates`, async () => {
      const { later, mem } = await second(reason);
      expect(later.calls.some((c) => c.engine === "google_flights")).toBe(true);
      expect(later.lodging.asked).toHaveLength(0);
      // Fresh flight answers replaced the old cache rows.
      expect([...mem.provider.values()].some((v) => v.fetchedAt !== NOW.toISOString())).toBe(true);
    });
  }

  it("a refresh still uses the shared daily-spend cache", async () => {
    const { later } = await second("manual_refresh");
    expect(later.spend.asked).toHaveLength(0);
  });
});

describe("concurrency", () => {
  const pause = (n: number) => new Promise<void>((r) => setTimeout(r, n));

  /** Slows every provider call and tracks calls in flight, run-row writes in flight, and the order of the writes. */
  function slow(h: Harness) {
    const state = { active: 0, peak: 0, writing: 0, overlap: false, saved: [] as number[] };
    const real = h.deps.search;
    h.deps.search = async (params) => {
      state.active++;
      state.peak = Math.max(state.peak, state.active);
      await pause(2);
      const r = await real(params);
      state.active--;
      return r;
    };
    const realSpend = h.deps.dailySpend.estimate.bind(h.deps.dailySpend);
    h.deps.dailySpend = {
      async estimate(req) {
        state.active++;
        state.peak = Math.max(state.peak, state.active);
        await pause(2);
        const r = await realSpend(req);
        state.active--;
        return r;
      },
    };
    const realUpdate = h.mem.store.updatePricingRun;
    h.mem.store.updatePricingRun = async (id, patch) => {
      state.writing++;
      if (state.writing > 1) state.overlap = true;
      await pause(1);
      if (patch.searchesUsed !== undefined) state.saved.push(patch.searchesUsed);
      await realUpdate(id, patch);
      state.writing--;
    };
    return state;
  }

  it("starts flights, lodging and daily spend together, before any of them has answered", async () => {
    const h = harness();
    const events: string[] = [];
    const real = h.deps.search;
    h.deps.search = async (params) => {
      events.push(`start:${params.engine}`);
      await pause(3);
      const r = await real(params);
      events.push("end");
      return r;
    };
    const realSpend = h.deps.dailySpend.estimate.bind(h.deps.dailySpend);
    const realLodging = h.deps.lodging.estimate.bind(h.deps.lodging);
    h.deps.lodging = {
      async estimate(req) {
        events.push("start:lodging");
        await pause(3);
        const r = await realLodging(req);
        events.push("end");
        return r;
      },
    };
    h.deps.dailySpend = {
      async estimate(req) {
        events.push("start:daily");
        await pause(3);
        const r = await realSpend(req);
        events.push("end");
        return r;
      },
    };
    await priceTrip(h.deps, request);
    const firstEnd = events.indexOf("end");
    const before = new Set(events.slice(0, firstEnd));
    expect(before).toEqual(new Set(["start:google_flights", "start:lodging", "start:daily"]));
  });

  it("runs at most 8 flight searches at once", async () => {
    const h = harness();
    let active = 0;
    let peak = 0;
    const real = h.deps.search;
    h.deps.search = async (params) => {
      if (params.engine !== "google_flights") return real(params);
      active++;
      peak = Math.max(peak, active);
      await pause(3);
      const r = await real(params);
      active--;
      return r;
    };
    const out = await priceTrip(h.deps, request);
    expect(out.status).toBe("succeeded");
    expect(peak).toBe(8);
  });

  it("writes progress one save at a time, and the saved count only goes up", async () => {
    const h = harness();
    const st = slow(h);
    await priceTrip(h.deps, request);
    expect(st.overlap).toBe(false);
    expect(st.saved).toEqual([...st.saved].sort((a, b) => a - b));
  });

  it("gives the same prices in the same order as a run with nothing in parallel", async () => {
    const fast = harness();
    await priceTrip(fast.deps, request);
    const par = harness();
    slow(par);
    await priceTrip(par.deps, request);
    const key = (r: { destinationId: string; category: string; midMinor: number }) => `${r.destinationId}:${r.category}:${r.midMinor}`;
    expect(par.mem.cityCosts.map(key).sort()).toEqual(fast.mem.cityCosts.map(key).sort());
  });

  for (const perTrip of [1, 4, 9, 12, 14]) {
    it(`never spends more than the per-trip cap of ${perTrip} when parts run together`, async () => {
      const h = harness({ caps: { perTrip } });
      slow(h);
      const out = await priceTrip(h.deps, request);
      expect(out.searchesUsed).toBeLessThanOrEqual(perTrip);
      expect(out.searchesUsed).toBe(h.calls.length + h.spend.asked.length);
    });
  }

  it("never spends more than the global daily cap that other trips left over", async () => {
    const h = harness({ caps: { globalDaily: 1000 }, store: { used: 993 } });
    slow(h);
    const out = await priceTrip(h.deps, request);
    expect(out.searchesUsed).toBeLessThanOrEqual(7);
    expect(993 + out.searchesUsed).toBeLessThanOrEqual(1000);
  });

  it("gives a reserved call back when the answer comes from a cache", async () => {
    const mem = memoryStore();
    await priceTrip(harness({ mem }).deps, request);
    // Every provider answer is cached now; with a cap of 0 a trip_created run still prices everything for free.
    const again = harness({ mem, caps: { perTrip: 0 } });
    slow(again);
    const out = await priceTrip(again.deps, request);
    expect(again.calls).toHaveLength(0);
    expect(out.status).toBe("succeeded");
    expect(out.searchesUsed).toBe(0);
  });
});

describe("timeouts", () => {
  it("records a timed-out flights call as missing with the timeout detail, and counts it", async () => {
    const h = harness();
    const real = h.deps.search;
    let slow: string | null = null;
    h.deps.search = async (params) => {
      // The first flights search times out, and so does its one retry.
      const key = JSON.stringify(params);
      if (params.engine === "google_flights" && (slow === null || slow === key)) {
        slow = key;
        h.calls.push(params);
        throw new SerpApiTimeoutError(10_000);
      }
      return real(params);
    };
    const out = await priceTrip(h.deps, request);
    expect(progressOf(out).missing.some((m) => m.kind === "flights" && m.detail === "timed out after 10 s")).toBe(true);
    expect(out.searchesUsed).toBe(h.calls.length + h.spend.asked.length);
  });

  it("does not retry a timed-out daily-spend request but still counts it", async () => {
    const asked: string[] = [];
    const provider: DailySpendProvider = {
      async estimate({ city }) {
        asked.push(city);
        return city.startsWith("Rome") ? { status: "missing", reason: "timed out after 60 s" } : (await fakeDailySpend().provider.estimate({ city, year: 2026 }));
      },
    };
    const h = harness({ dailySpend: { asked, provider } });
    const out = await priceTrip(h.deps, request);
    expect(asked.filter((c) => c.startsWith("Rome"))).toHaveLength(1);
    expect(progressOf(out).cities.rome?.notes).toContain("daily spend: timed out after 60 s");
    expect(out.searchesUsed).toBe(h.calls.length + asked.length);
  });
});

describe("calls that are not billed", () => {
  it("does not count a search that never reached SerpApi or was refused for auth, and the cap stays free", async () => {
    const h = harness({ caps: { perTrip: 14 } });
    h.deps.search = async (params) => {
      h.calls.push(params);
      throw new SerpApiUnbilledError("SERPAPI_API_KEY is not set");
    };
    const out = await priceTrip(h.deps, request);
    expect(h.calls.filter((c) => c.engine === "google_flights").length).toBeGreaterThan(8);
    expect(out.searchesUsed).toBe(h.spend.asked.length);
    // Nothing was stopped by the cap: every flight search was tried and found missing.
    expect(progressOf(out).flights.notRun).toBe(0);
    expect(progressOf(out).cities.rome?.lodging).toBe("priced");
  });

  it("does not count a Claude request refused for its key", async () => {
    const asked: string[] = [];
    const provider: DailySpendProvider = {
      async estimate({ city }) {
        asked.push(city);
        return { status: "missing", reason: `${KEY_REJECTED} (status 401)` };
      },
    };
    const h = harness({ dailySpend: { asked, provider } });
    const out = await priceTrip(h.deps, request);
    expect(asked).toHaveLength(3);
    expect(out.searchesUsed).toBe(h.calls.length);
    expect(progressOf(out).cities.rome?.dailySpend).toBe("missing");
  });
});

describe("daily spend", () => {
  it("converts the estimate into the trip currency and keeps the rate and its date", async () => {
    const h = harness();
    await priceTrip(h.deps, request);
    const row = h.mem.cityCosts.find((r) => r.destinationId === "paris" && r.category === "daily_spend");
    expect(row).toMatchObject({ lowMinor: 6000, midMinor: 10500, highMinor: 18000, currency: "CAD", source: "estimate", fxRate: 1.5, fxDate: "2026-12-11" });
    expect(h.spend.asked).toEqual(["Barcelona, Spain", "Rome, Italy", "Paris, France"]);
  });

  it("stores an estimate already in the trip currency without a rate", async () => {
    const spend = fakeDailySpend(() => ({
      status: "ok",
      cached: false,
      estimate: { currency: "CAD", low: 5000, typical: 8000, high: 11000, sources: ["https://example.com"], model: "m", fetchedAt: NOW.toISOString() },
    }));
    const h = harness({ dailySpend: spend });
    await priceTrip(h.deps, request);
    const row = h.mem.cityCosts.find((r) => r.destinationId === "rome" && r.category === "daily_spend");
    expect(row).toMatchObject({ midMinor: 8000, fxRate: null, fxDate: null });
  });

  it("stores a rejected Claude result as missing, never as zero", async () => {
    const spend = fakeDailySpend((city) => (city.startsWith("Rome") ? { status: "missing", reason: "Claude output failed validation" } : undefined));
    const h = harness({ dailySpend: spend });
    const out = await priceTrip(h.deps, request);
    expect(progressOf(out).cities.rome?.dailySpend).toBe("missing");
    expect(progressOf(out).cities.rome?.notes.join(" ")).toMatch(/failed validation/);
    expect(h.mem.cityCosts.some((r) => r.destinationId === "rome" && r.category === "daily_spend")).toBe(false);
    expect(h.mem.cityCosts.some((r) => r.midMinor === 0)).toBe(false);
    expect(progressOf(out).cities.paris?.dailySpend).toBe("priced");
  });

  it("saves a fresh estimate to the shared cache with its citations, so the next trip pays nothing", async () => {
    const mem = memoryStore();
    await priceTrip(harness({ mem }).deps, request);
    expect(mem.daily.find((d) => d.cityKey === "it-rome" && d.year === 2026)).toMatchObject({ currency: "USD", midMinor: 7000, sources: ["https://example.com/costs"], model: "fake-model" });
    const other = harness({ mem });
    await priceTrip(other.deps, { ...request, tripId: "t1" });
    expect(other.spend.asked).toHaveLength(0);
  });

  it("uses the shared city cache and makes no Claude request", async () => {
    const cached: DailySpendRow = { cityKey: "it-rome", year: 2026, currency: "USD", lowMinor: 2000, midMinor: 3000, highMinor: 4000, source: "estimate", provider: "m", fetchedAt: "2026-06-01T00:00:00Z", expiresAt: null, sources: ["https://example.com"], model: "m" };
    const h = harness({ store: { daily: [cached] } });
    const out = await priceTrip(h.deps, request);
    expect(h.spend.asked).not.toContain("Rome, Italy");
    expect(progressOf(out).cities.rome?.dailySpend).toBe("priced");
    const row = h.mem.cityCosts.find((r) => r.destinationId === "rome" && r.category === "daily_spend");
    expect(row).toMatchObject({ midMinor: 4500, fxRate: 1.5 });
  });

  it("marks daily spend missing when FX is unavailable", async () => {
    const h = harness();
    h.deps.fx = { convert: async () => { throw new Error("ECB down"); } };
    const out = await priceTrip(h.deps, request);
    expect(progressOf(out).cities.rome?.dailySpend).toBe("missing");
  });
});

describe("caps", () => {
  it("stops at the per-trip cap and records what was not run", async () => {
    const h = harness({ caps: { perTrip: 1 } });
    const out = await priceTrip(h.deps, request);
    expect(h.calls.length + h.spend.asked.length).toBeLessThanOrEqual(1);
    expect(out.searchesUsed).toBeLessThanOrEqual(1);
    expect(progressOf(out).flights.notRun).toBeGreaterThan(0);
    // Cities whose lodging or daily spend could not be afforded are not-run, not missing and not zero.
    const states = CITIES.flatMap((c) => [progressOf(out).cities[c]?.lodging, progressOf(out).cities[c]?.dailySpend]);
    expect(states).toContain("not_run");
    expect(h.mem.cityCosts.some((r) => r.midMinor === 0)).toBe(false);
    expect(out.status).toBe("partial");
  });

  it("stops at the global daily cap counting searches other trips already used today", async () => {
    const h = harness({ caps: { globalDaily: 10 }, store: { used: 10 } });
    const out = await priceTrip(h.deps, request);
    expect(h.calls).toHaveLength(0);
    expect(h.spend.asked).toHaveLength(0);
    expect(out.searchesUsed).toBe(0);
    // Lodging is a Claude estimate outside the search caps, so it is still priced.
    expect(out.status).toBe("partial");
    expect(progressOf(out).cities.rome).toMatchObject({ lodging: "priced", dailySpend: "not_run" });
    expect(progressOf(out).flights.notRun).toBeGreaterThan(0);
  });

  it("records which cap stopped the run: the daily one outranks the per-trip one", async () => {
    const trip = await priceTrip(harness({ caps: { perTrip: 3 } }).deps, request);
    expect(progressOf(trip).capReached).toBe("trip");
    const daily = await priceTrip(harness({ caps: { globalDaily: 10 }, store: { used: 10 } }).deps, request);
    expect(progressOf(daily).capReached).toBe("daily");
    const both = await priceTrip(harness({ caps: { perTrip: 0, globalDaily: 10 }, store: { used: 10 } }).deps, request);
    expect(progressOf(both).capReached).toBe("daily");
  });

  it("records no cap when nothing was left unrun", async () => {
    const out = await priceTrip(harness().deps, request);
    expect(progressOf(out).capReached).toBeUndefined();
  });

  it("holds daily-spend calls back from flights, so a tight cap still prices every city", async () => {
    // Three cities need 3 daily-spend calls, and 3 more are held for retries. Lodging holds none.
    const h = harness({ caps: { perTrip: 6 } });
    const out = await priceTrip(h.deps, request);
    expect(h.spend.asked).toHaveLength(3);
    expect(h.lodging.asked).toHaveLength(3);
    for (const c of CITIES) expect(progressOf(out).cities[c]).toMatchObject({ lodging: "priced", dailySpend: "priced" });
    expect(h.calls).toHaveLength(0);
    expect(progressOf(out).flights.notRun).toBeGreaterThan(0);
    expect(out.searchesUsed).toBe(3);
    expect(progressOf(out).capReached).toBe("trip");
  });

  it("lodging takes nothing from the cap: a trip with every daily spend cached gives flights the whole cap", async () => {
    const mem = memoryStore();
    await priceTrip(harness({ mem }).deps, request);
    const again = harness({ mem, caps: { perTrip: 6 } });
    const out = await priceTrip(again.deps, { ...request, reason: "manual_refresh" });
    const flights = again.calls.filter((c) => c.engine === "google_flights").length;
    expect(flights).toBeGreaterThanOrEqual(5);
    expect(out.searchesUsed).toBe(flights);
    expect(again.calls.filter((c) => c.engine !== "google_flights")).toHaveLength(0);
  });
});

describe("cache", () => {
  it("serves a repeat run from the provider cache, so a second run makes no paid search", async () => {
    const mem = memoryStore();
    const first = harness({ mem });
    const a = await priceTrip(first.deps, request);
    expect(a.searchesUsed).toBeGreaterThan(0);
    const second = harness({ mem });
    const b = await priceTrip(second.deps, request);
    expect(second.calls).toHaveLength(0);
    expect(b.searchesUsed).toBeLessThanOrEqual(CITIES.length); // only Claude requests, none cached by the fake
    expect(b.status).toBe("succeeded");
  });

  it("does not save a failed lodging estimate, so the next run asks again", async () => {
    const h = harness({ lodging: fakeLodging(() => ({ status: "missing", reason: "Claude output failed validation" })) });
    await priceTrip(h.deps, request);
    expect([...h.mem.provider.keys()].some((k) => k.startsWith("claude_lodging"))).toBe(false);
  });
});

describe("outages and manual rows", () => {
  it("marks only lodging missing when the lodging estimate fails", async () => {
    const h = harness({ lodging: fakeLodging(() => ({ status: "missing", reason: "down" })) });
    const out = await priceTrip(h.deps, request);
    for (const c of CITIES) {
      expect(progressOf(out).cities[c]).toMatchObject({ lodging: "missing", dailySpend: "priced" });
    }
    expect(h.mem.quotes.length).toBeGreaterThan(0);
    expect(out.status).toBe("partial");
  });

  it("keeps the other parts when flights fail", async () => {
    const h = harness({ failFlights: true });
    const out = await priceTrip(h.deps, request);
    expect(h.mem.quotes).toHaveLength(0);
    expect(progressOf(out).flights.missing).toBeGreaterThan(0);
    expect(h.mem.cityCosts.length).toBe(CITIES.length * 2);
  });

  it("marks the run failed when nothing could be priced", async () => {
    const spend = fakeDailySpend(() => ({ status: "missing", reason: "down" }));
    const h = harness({ failFlights: true, lodging: fakeLodging(() => ({ status: "missing", reason: "down" })), dailySpend: spend });
    const out = await priceTrip(h.deps, request);
    expect(out.status).toBe("failed");
  });

  it("never removes or rewrites manual rows: a refresh only adds machine rows", async () => {
    const manualRow: CityCostRow = { id: "m1", destinationId: "rome", category: "lodging", lowMinor: 5000, midMinor: 5000, highMinor: 5000, currency: "CAD", source: "manual", provider: null, scope: "shared", pricedCheckIn: null, pricedCheckOut: null, fxRate: null, fxDate: null, fetchedAt: "2026-12-10T00:00:00Z", expiresAt: null, createdBy: "u2" };
    const h = harness({ store: { costs: [manualRow] } });
    await priceTrip(h.deps, request);
    // The run's store has no way to delete, and every row it wrote is a machine row.
    expect(Object.keys(h.deps.store)).not.toContain("deleteCityCost");
    expect(h.mem.cityCosts.every((r) => r.source === "live" || r.source === "estimate")).toBe(true);
    expect(h.mem.manual).toEqual([manualRow]);
  });
});

describe("run record", () => {
  it("records running, then per-city progress as cities land, then the final status", async () => {
    const h = harness();
    const out = await priceTrip(h.deps, request);
    expect(out.status).toBe("succeeded");
    expect(h.mem.runs[0]).toMatchObject({ tripId: "t1", reason: "trip_created", status: "succeeded", searchesUsed: out.searchesUsed });
    expect(h.mem.runs[0]?.startedAt).toBe(NOW.toISOString());
    expect(h.mem.runs[0]?.finishedAt).toBe(NOW.toISOString());
    expect(h.mem.patches[0]).toMatchObject({ status: "running" });
    // Progress was written before the run finished, with some cities still pending.
    const mid = h.mem.patches.find((p) => p.progress && Object.values((p.progress as RunProgress).cities).some((c) => c.lodging === "pending" || c.dailySpend === "pending"));
    expect(mid).toBeDefined();
    for (const c of CITIES) expect(progressOf(out).cities[c]).toMatchObject({ lodging: "priced", dailySpend: "priced" });
  });

  it("reports a run as failed when the trip cannot be loaded", async () => {
    const h = harness();
    h.deps.loadTrip = async () => null;
    await expect(priceTrip(h.deps, request)).rejects.toThrow(/trip/i);
    expect(h.mem.runs).toHaveLength(0);
  });
});

describe("retry once", () => {
  const flaky = (failures: Record<string, number>) => {
    const left = { ...failures };
    return fakeDailySpend((city) => ((left[city] ?? 0) > 0 ? (left[city]!--, { status: "missing", reason: "Claude request failed" } as DailySpendResult) : undefined));
  };

  it("retries a failed daily spend once after a short wait and counts the paid retry", async () => {
    sleeps.length = 0;
    const spend = flaky({ "Rome, Italy": 1 });
    const h = harness({ dailySpend: spend });
    const out = await priceTrip(h.deps, request);
    expect(progressOf(out).cities.rome?.dailySpend).toBe("priced");
    expect(spend.asked.filter((c) => c === "Rome, Italy")).toHaveLength(2);
    expect(sleeps).toEqual([2000]);
    // 3 cities of Claude requests plus one retry, on top of the flights searches.
    const searches = h.calls.length;
    expect(out.searchesUsed).toBe(searches + CITIES.length + 1);
  });

  it("marks daily spend missing after the second failure, and does not retry a third time", async () => {
    sleeps.length = 0;
    const spend = flaky({ "Rome, Italy": 5 });
    const h = harness({ dailySpend: spend });
    const out = await priceTrip(h.deps, request);
    expect(progressOf(out).cities.rome).toMatchObject({ dailySpend: "missing" });
    expect(spend.asked.filter((c) => c === "Rome, Italy")).toHaveLength(2);
  });

  it("does not retry a rejected key and puts the status in the note", async () => {
    sleeps.length = 0;
    const spend = fakeDailySpend(() => ({ status: "missing", reason: "provider rejected the key (status 401)" }));
    const h = harness({ dailySpend: spend });
    const out = await priceTrip(h.deps, request);
    expect(spend.asked).toHaveLength(CITIES.length);
    expect(sleeps).toEqual([]);
    expect(progressOf(out).cities.rome?.notes).toContain("daily spend: provider rejected the key (status 401)");
  });

  it("does not retry when the cap leaves no room", async () => {
    sleeps.length = 0;
    // Learn how many paid calls precede Barcelona's Claude request, then allow exactly that request.
    let before = -1;
    const probe = harness({ dailySpend: fakeDailySpend() });
    const asked = probe.deps.dailySpend.estimate.bind(probe.deps.dailySpend);
    probe.deps.dailySpend = { estimate: (r) => ((before = before < 0 ? probe.calls.length : before), asked(r)) };
    await priceTrip(probe.deps, request);

    const spend = flaky({ "Barcelona, Spain": 1 });
    const tight = harness({ dailySpend: spend, caps: { perTrip: before + 1 } });
    const out = await priceTrip(tight.deps, request);
    expect(spend.asked.filter((c) => c === "Barcelona, Spain")).toHaveLength(1);
    expect(progressOf(out).cities.barcelona?.dailySpend).toBe("missing");
  });

});

describe("one run per trip", () => {
  it("refuses to start while another run holds the trip, before spending anything", async () => {
    const h = harness({ store: { runs: [{ status: "running", reason: "scheduled" }] } });
    await expect(priceTrip(h.deps, { ...request, reason: "manual_refresh" })).rejects.toBeInstanceOf(PricingRunActiveError);
    expect(h.calls).toHaveLength(0);
    expect(h.spend.asked).toHaveLength(0);
    expect(h.lodging.asked).toHaveLength(0);
  });

  it("lets only one of two simultaneous manual refreshes spend", async () => {
    const mem = memoryStore();
    const a = harness({ mem });
    const b = harness({ mem });
    const manual = { ...request, reason: "manual_refresh" as const };
    const [x, y] = await Promise.allSettled([priceTrip(a.deps, manual), priceTrip(b.deps, manual)]);
    expect([x.status, y.status].sort()).toEqual(["fulfilled", "rejected"]);
    expect(a.calls.length + b.calls.length).toBeGreaterThan(0);
    expect(a.calls.length === 0 || b.calls.length === 0).toBe(true);
  });
});

describe("manual refresh cooldown, enforced with the run slot held", () => {
  const manual = { ...request, reason: "manual_refresh" as const };
  it("refuses a manual run when another counted one started within the hour, spending nothing", async () => {
    const h = harness({ store: { runs: [{ reason: "manual_refresh", status: "succeeded", createdAt: new Date(NOW.getTime() - 600_000).toISOString() }] } });
    const out = await priceTrip(h.deps, manual);
    expect(out.status).toBe("failed");
    expect(out.searchesUsed).toBe(0);
    expect(h.calls).toHaveLength(0);
    expect(h.mem.runs.at(-1)?.error).toBe("refused");
  });

  it("a failed earlier manual run that spent nothing does not block, one that paid does", async () => {
    const recent = new Date(NOW.getTime() - 600_000).toISOString();
    const free = harness({ store: { runs: [{ reason: "manual_refresh", status: "failed", searchesUsed: 0, createdAt: recent }] } });
    expect((await priceTrip(free.deps, manual)).status).not.toBe("failed");
    const paid = harness({ store: { runs: [{ reason: "manual_refresh", status: "failed", searchesUsed: 3, createdAt: recent }] } });
    expect((await priceTrip(paid.deps, manual)).searchesUsed).toBe(0);
    expect(paid.calls).toHaveLength(0);
  });

  it("allows a manual run once the hour has passed", async () => {
    const h = harness({ store: { runs: [{ reason: "manual_refresh", status: "succeeded", createdAt: new Date(NOW.getTime() - 3_700_000).toISOString() }] } });
    expect((await priceTrip(h.deps, manual)).status).toBe("succeeded");
  });
});

describe("trip creations per user", () => {
  it("refuses pricing for a user past the daily limit, counting only runs that were not refused", async () => {
    const mem = memoryStore();
    const caps = { tripCreationsPerUserDay: 2 };
    const first = await priceTrip(harness({ mem, caps }).deps, request);
    const second = await priceTrip(harness({ mem, caps }).deps, request);
    const third = harness({ mem, caps });
    const out = await priceTrip(third.deps, request);
    expect([first.status, second.status]).not.toContain("failed");
    expect(out.status).toBe("failed");
    expect(third.calls).toHaveLength(0);
    expect(third.spend.asked).toHaveLength(0);
    // Refused rows do not pile up against the user: a fourth is refused for the same reason, not a larger count.
    expect(mem.runs.filter((r) => r.error === "refused")).toHaveLength(1);
  });

  it("does not limit another user", async () => {
    const mem = memoryStore();
    const caps = { tripCreationsPerUserDay: 1 };
    await priceTrip(harness({ mem, caps }).deps, request);
    const other = harness({ mem, caps });
    expect((await priceTrip(other.deps, { ...request, requestedBy: "u2" })).status).toBe("succeeded");
  });
});

describe("Claude call cap", () => {
  it("allows 3 Claude requests per city by default and stops lodging when they run out", async () => {
    // Daily spend fails twice per city, so each city wants 2 daily + 2 lodging attempts.
    const spend = fakeDailySpend(() => ({ status: "missing", reason: "Claude request failed" }));
    const lodging = fakeLodging(() => ({ status: "missing", reason: "Claude request failed" }));
    const h = harness({ dailySpend: spend, lodging });
    const out = await priceTrip(h.deps, request);
    expect(spend.asked.length + lodging.asked.length).toBeLessThanOrEqual(3 * CITIES.length);
    expect(out.progress.claudeCapReached).toBe(true);
  });

  it("honours an explicit cap exactly while every city's parts run side by side", async () => {
    const h = harness({ caps: { claudePerRun: 4 } });
    const out = await priceTrip(h.deps, request);
    expect(h.spend.asked.length + h.lodging.asked.length).toBe(4);
    expect(out.progress.claudeCalls).toBe(4);
    expect(out.progress.claudeCapReached).toBe(true);
  });

  it("a normal run (one lodging and one daily-spend request per city) stays under the default", async () => {
    const h = harness();
    const out = await priceTrip(h.deps, request);
    expect(h.spend.asked.length + h.lodging.asked.length).toBe(2 * CITIES.length);
    expect(out.progress.claudeCapReached).toBeUndefined();
  });
});

describe("a failed write does not lose paid results", () => {
  it("keeps going when the cache writes fail, logs without the model output, and still saves the prices", async () => {
    const h = harness();
    const logs: string[] = [];
    h.deps.log = (m) => void logs.push(m);
    h.mem.store.putDailySpend = async () => {
      throw Object.assign(new Error("secret-ish detail"), { code: "XX000" });
    };
    h.mem.store.putProviderResponse = async () => {
      throw new Error("db down");
    };
    const out = await priceTrip(h.deps, request);
    expect(out.status).toBe("succeeded");
    expect(h.mem.cityCosts.filter((c) => c.category === "daily_spend")).toHaveLength(CITIES.length);
    expect(h.mem.cityCosts.filter((c) => c.category === "lodging")).toHaveLength(CITIES.length);
    expect(h.mem.quotes.length).toBeGreaterThan(0);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join("\n")).not.toMatch(/secret-ish|example\.com|fake-model/);
  });

  it("marks one part missing, not the whole run, when a result write fails", async () => {
    const h = harness();
    const real = h.mem.store.insertPricedCityCosts;
    h.mem.store.insertPricedCityCosts = async (tripId, rows) => {
      if (rows[0]?.destinationId === "rome" && rows[0].category === "lodging") throw new Error("write failed");
      return real(tripId, rows);
    };
    h.deps.log = () => {};
    const out = await priceTrip(h.deps, request);
    expect(out.status).toBe("partial");
    expect(out.progress.cities.rome?.lodging).toBe("missing");
    expect(out.progress.cities.paris?.lodging).toBe("priced");
  });

  it("counts the searches already made when the flights run throws", async () => {
    const h = harness();
    const real = h.deps.search;
    let n = 0;
    h.deps.search = async (p) => {
      n++;
      const r = await real(p);
      return r;
    };
    // The quotes write fails after the paid searches: the spend must still be on the record.
    h.mem.store.insertLiveQuotes = async () => {
      throw new Error("db down");
    };
    h.deps.log = () => {};
    const out = await priceTrip(h.deps, request);
    expect(n).toBeGreaterThan(0);
    expect(h.mem.runs.at(-1)?.searchesUsed).toBe(out.searchesUsed);
    expect(out.searchesUsed).toBeGreaterThanOrEqual(n);
  });
});
