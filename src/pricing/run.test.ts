import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generateRouteOptions } from "@/domain/engine/generate";
import { validateInput } from "@/domain/engine/validate";
import { asiaDryRun, europeDryRun } from "@/domain/planner/catalog";
import { planSearches } from "@/domain/planner/plan";
import type { PlannedSearch, PlannerInput } from "@/domain/planner/types";
import { FLIGHTS_ONLY_PROVIDER, buildFlightsOnlyTrip } from "./flights-only-trip";
import { renderReport } from "./report";
import { runPlan } from "./run";
import { fakeResponse, fakeSearch, memoryCache } from "./run.fixtures";
import { diskCache, cacheKey } from "./serpapi/cache";
import { SerpApiError, SerpApiTimeoutError, SerpApiUnbilledError, buildSearchParams, searchOnce } from "./serpapi/client";

function planOf(input: PlannerInput) {
  const plan = planSearches(input);
  if (!plan.ok) throw new Error("planner rejected the fixture");
  return plan;
}
const europe = planOf(europeDryRun);
const jaws = europe.searches.filter((s) => s.kind === "open_jaw");
const oneWays = europe.searches.filter((s) => s.kind === "one_way");
const run = (searches: PlannedSearch[], deps: Partial<Parameters<typeof runPlan>[1]> & { search: Parameters<typeof runPlan>[1]["search"] }) =>
  runPlan(searches, { input: europeDryRun, maxSearches: 100, ...deps });

/** A provider that answers after a pause and records how many calls were in flight at once. */
function slowSearch() {
  const inner = fakeSearch();
  let active = 0;
  let peak = 0;
  const search: typeof inner.search = async (params) => {
    active++;
    peak = Math.max(peak, active);
    // Calls finish out of order: later ones answer sooner.
    for (let i = 0; i < 5 - (inner.calls.length % 5); i++) await new Promise((r) => setTimeout(r, 0));
    const r = await inner.search(params);
    active--;
    return r;
  };
  return { search, calls: inner.calls, peak: () => peak };
}

describe("calls that are not billed", () => {
  it("hands the reserved call back, so a refused key never uses up the cap", async () => {
    const calls: number[] = [];
    const r = await run(europe.searches, {
      maxSearches: 2,
      search: async () => {
        calls.push(1);
        throw new SerpApiUnbilledError("HTTP 401");
      },
    });
    expect(r.paidCalls).toBe(0);
    expect(r.notRun).toHaveLength(0);
    expect(calls.length).toBeGreaterThan(2);
    expect(r.missing.length).toBeGreaterThan(2);
  });

  it("still counts a timeout and a plain provider error", async () => {
    let n = 0;
    const r = await run(europe.searches, {
      maxSearches: 100,
      search: async () => {
        throw n++ % 2 ? new SerpApiTimeoutError(10_000) : new SerpApiError("HTTP 502");
      },
    });
    expect(r.paidCalls).toBe(n);
  });
});

describe("concurrency", () => {
  it("runs independent searches side by side, eight at a time at most", async () => {
    const slow = slowSearch();
    const r = await run(europe.searches, { search: slow.search });
    expect(slow.peak()).toBe(8);
    expect(r.usable.length).toBeGreaterThan(0);
  });

  it("gives the same result and order as one at a time", async () => {
    const one = await run(europe.searches, { search: slowSearch().search, concurrency: 1 });
    const eight = await run(europe.searches, { search: slowSearch().search });
    expect(eight.usable.map((p) => p.id)).toEqual(one.usable.map((p) => p.id));
    expect(eight.paidCalls).toBe(one.paidCalls);
  });

  for (const cap of [1, 2, 3, 5, 7, 9]) {
    it(`never makes more than ${cap} paid calls under concurrency, and an open-jaw is never left half done`, async () => {
      const slow = slowSearch();
      const r = await run(europe.searches, { search: slow.search, maxSearches: cap });
      expect(slow.calls.length).toBeLessThanOrEqual(cap);
      expect(r.paidCalls).toBe(slow.calls.length);
      const sequential = await run(europe.searches, { search: fakeSearch().search, maxSearches: cap, concurrency: 1 });
      expect(r.notRun.map((n) => n.id)).toEqual(sequential.notRun.map((n) => n.id));
      expect(r.paidCalls).toBe(sequential.paidCalls);
    });
  }

  it("counts a timed-out call as paid and moves on", async () => {
    const inner = fakeSearch();
    let first = true;
    const r = await run(oneWays.slice(0, 3), {
      search: async (params) => {
        if (first) {
          first = false;
          throw new SerpApiTimeoutError(10_000);
        }
        return inner.search(params);
      },
    });
    expect(r.paidCalls).toBe(3);
    expect(r.missing).toHaveLength(1);
    expect(r.missing[0]?.detail).toBe("timed out after 10 s");
    expect(r.usable).toHaveLength(2);
  });
});

describe("search limit", () => {
  it("stops before overspending and records the rest as not run", async () => {
    const fake = fakeSearch();
    const r = await run(europe.searches, { search: fake.search, maxSearches: 3 });
    expect(fake.calls).toHaveLength(2);
    expect(r.paidCalls).toBe(2);
    expect(r.notRun.map((n) => n.id)).toEqual(europe.searches.slice(1).map((s) => s.id));
    expect(r.usable).toHaveLength(1);
  });

  it("does not start an open-jaw when only 1 search remains", async () => {
    const fake = fakeSearch();
    const r = await run(europe.searches, { search: fake.search, maxSearches: 1 });
    expect(fake.calls).toHaveLength(0);
    expect(r.paidCalls).toBe(0);
    expect(r.notRun).toHaveLength(europe.searches.length);
    expect(r.notRun[0]?.reason).toMatch(/needs 2, 1 remaining/);
  });

  it("counts only uncached calls and never starts a call 2 it cannot pay for", async () => {
    const cache = memoryCache();
    const first = fakeSearch();
    await run(jaws.slice(0, 1), { search: first.search, cache });
    // Call 1 is now cached, call 2 is cached too: free even with a limit of 0.
    const again = fakeSearch();
    const r = await run(jaws.slice(0, 1), { search: again.search, cache, maxSearches: 0 });
    expect(again.calls).toHaveLength(0);
    expect(r.usable.filter((p) => p.kind === "open_jaw")).toHaveLength(1);

    // Only call 1 cached, 0 left for call 2: the search is reported as not run.
    const half = memoryCache();
    const jaw = jaws[0] as PlannedSearch;
    const p1 = buildSearchParams({ kind: "multi_city", legs: jaw.legs });
    half.put(p1, { text: JSON.stringify(fakeResponse(p1)), fetchedAt: "2026-11-07T12:00:00.000Z" });
    const blocked = fakeSearch();
    const r2 = await run([jaw], { search: blocked.search, cache: half, maxSearches: 0 });
    expect(blocked.calls).toHaveLength(0);
    expect(r2.notRun).toHaveLength(1);
    expect(r2.usable).toHaveLength(0);
  });
});

describe("cache", () => {
  it("a cached call costs nothing and makes no call", async () => {
    const cache = memoryCache();
    const first = fakeSearch();
    const a = await run(europe.searches, { search: first.search, cache });
    expect(a.paidCalls).toBe(18);
    expect(a.cachedCalls).toBe(0);

    const second = fakeSearch({ override: () => { throw new Error("must not be called"); } });
    const b = await run(europe.searches, { search: second.search, cache, maxSearches: 0 });
    expect(second.calls).toHaveLength(0);
    expect(b.paidCalls).toBe(0);
    expect(b.cachedCalls).toBe(18);
    expect(b.usable).toHaveLength(a.usable.length);
  });
});

describe("failures", () => {
  it("a provider error becomes missing and the run continues", async () => {
    const target = buildSearchParams({ kind: "one_way", legs: (oneWays[0] as PlannedSearch).legs });
    const fake = fakeSearch();
    const search = async (params: Record<string, string>) => {
      if (cacheKey(params) === cacheKey(target)) throw new SerpApiError("HTTP 500");
      return fake.search(params);
    };
    const r = await run(oneWays, { search });
    expect(r.missing).toEqual([{ id: (oneWays[0] as PlannedSearch).id, kind: "one_way", reason: "provider_error", detail: "HTTP 500" }]);
    expect(r.usable).toHaveLength(oneWays.length - 1);
    expect(r.paidCalls).toBe(oneWays.length);
  });

  it("makes no call 2 when call 1 failed", async () => {
    const fake = fakeSearch({ override: () => JSON.stringify({ error: "Something went wrong" }) });
    const r = await run(jaws.slice(0, 1), { search: fake.search });
    // One multi-city call and no call 2; the two one-way fallbacks (home out, home back) also fail,
    // and so do the two home legs the wider fallback tries for one more city.
    expect(fake.calls.filter((c) => c.type === "3")).toHaveLength(1);
    expect(fake.calls).toHaveLength(5);
    expect(r.paidCalls).toBe(5);
    expect(r.missing.map((m) => m.reason)).toEqual(Array(5).fill("provider_error"));
    expect(r.usable).toHaveLength(0);
  });

  it("makes no call 2 when call 1 has no departure_token", async () => {
    const fake = fakeSearch({
      override: (p) => {
        const body = fakeResponse(p) as { best_flights: Record<string, unknown>[] };
        for (const o of body.best_flights) delete o.departure_token;
        return JSON.stringify(body);
      },
    });
    const r = await run(jaws.slice(0, 1), { search: fake.search });
    expect(fake.calls.filter((c) => c.type === "3")).toHaveLength(1);
    expect(r.missing[0]?.detail).toMatch(/departure_token/);
  });
});

describe("one-way fallback for long haul", () => {
  const noResults = JSON.stringify({ error: "Google Flights hasn't returned any results for this query." });
  const isJaw = (p: Record<string, string>) => p.type === "3";
  const home = europeDryRun.home.id;
  const idsOf = (r: Awaited<ReturnType<typeof runPlan>>) => r.usable.map((p) => p.id);

  it("a priced open-jaw triggers no one-way", async () => {
    const fake = fakeSearch();
    const r = await run(jaws, { search: fake.search });
    expect(fake.calls.filter((c) => !isJaw(c))).toHaveLength(0);
    expect(idsOf(r).some((id) => id.includes(`ow:${home}>`) || id.endsWith(`>${home}`))).toBe(false);
  });

  it("open-jaws with no results trigger exactly the needed home one-ways, out on the start date and back on the end date", async () => {
    const fake = fakeSearch({ override: (p) => (isJaw(p) ? noResults : undefined) });
    const r = await run(jaws, { search: fake.search });
    const oneWayCalls = fake.calls.filter((c) => !isJaw(c));
    // 3 cities as first, 3 as last, all open-jaws failed.
    expect(oneWayCalls).toHaveLength(6);
    expect(fake.calls.filter(isJaw)).toHaveLength(jaws.length);
    expect(idsOf(r).sort()).toEqual(
      ["barcelona", "paris", "rome"].flatMap((c) => [`ow:${home}>${c}`, `ow:${c}>${home}`]).sort(),
    );
    const out = r.usable.find((p) => p.id === `ow:${home}>rome`);
    const ret = r.usable.find((p) => p.id === `ow:rome>${home}`);
    expect(out?.kind === "one_way" && out.leg.from).toBe(home);
    expect(ret?.kind === "one_way" && ret.leg.to).toBe(home);
    const dateOf = (id: string) => {
      const call = oneWayCalls.find((c) => (id.includes(`>${home}`) ? c.arrival_id === europeDryRun.home.airports.join(",") : c.departure_id === europeDryRun.home.airports.join(",")));
      return call?.outbound_date;
    };
    expect(dateOf(`ow:${home}>rome`)).toBe(europeDryRun.startDate);
    expect(dateOf(`ow:rome>${home}`)).toBe(europeDryRun.endDate);
  });

  it("only searches the directions the failed open-jaws needed", async () => {
    // All open-jaws priced except the ones that start in barcelona and end in paris.
    const bad = jaws.find((j) => j.fromPlace === "barcelona" && j.toPlace === "paris") as PlannedSearch;
    const badKey = cacheKey(buildSearchParams({ kind: "multi_city", legs: bad.legs }));
    const fake = fakeSearch({ override: (p) => (isJaw(p) && cacheKey(p) === badKey ? noResults : undefined) });
    const r = await run(jaws, { search: fake.search });
    expect(fake.calls.filter((c) => !isJaw(c))).toHaveLength(2);
    expect(idsOf(r)).toEqual(expect.arrayContaining([`ow:${home}>barcelona`, `ow:paris>${home}`]));
    expect(r.usable.filter((p) => p.kind === "one_way")).toHaveLength(2);
  });

  it("counts toward the limit and marks what it cannot afford as not run", async () => {
    const fake = fakeSearch({ override: (p) => (isJaw(p) ? noResults : undefined) });
    const r = await run(jaws, { search: fake.search, maxSearches: jaws.length + 2 });
    expect(fake.calls.filter((c) => !isJaw(c))).toHaveLength(2);
    expect(r.paidCalls).toBe(jaws.length + 2);
    expect(r.notRun).toHaveLength(4);
    expect(r.notRun.every((n) => n.kind === "one_way" && n.reason.includes("search limit"))).toBe(true);
  });

  it("does not run when the open-jaw itself was not run", async () => {
    const fake = fakeSearch();
    const r = await run(jaws, { search: fake.search, maxSearches: 1 });
    expect(fake.calls).toHaveLength(0);
    expect(r.notRun).toHaveLength(jaws.length);
  });

  it("with only one open-jaw priced, routes exist for every order whose one-ways priced", async () => {
    const good = jaws.find((j) => j.fromPlace === "barcelona" && j.toPlace === "paris") as PlannedSearch;
    const goodKey = cacheKey(buildSearchParams({ kind: "multi_city", legs: good.legs }));
    const fake = fakeSearch({ override: (p) => (isJaw(p) && !p.departure_token && cacheKey(p) !== goodKey ? noResults : undefined) });
    const r = await run(europe.searches, { search: fake.search });
    expect(r.usable.filter((p) => p.kind === "open_jaw")).toHaveLength(1);
    const trip = { ...buildFlightsOnlyTrip(europeDryRun, r.usable), maxAlternatives: 20 };
    expect(validateInput(trip)).toEqual([]);
    const options = generateRouteOptions(trip);
    expect(options.ok).toBe(true);
    if (!options.ok) return;
    const orders = new Set(options.alternatives.map((a) => a.route.stops.map((s) => s.cityId).join(">")));
    // Routes that start or end elsewhere than barcelona/paris can only be priced from home one-ways.
    // The alternatives are a Pareto selection, so not all six orders need to appear.
    const viaOneWays = options.alternatives.filter((a) => {
      const ids = a.route.stops.map((x) => x.cityId);
      return ids[0] !== "barcelona" || ids[ids.length - 1] !== "paris";
    });
    expect(viaOneWays.length).toBeGreaterThan(0);
    expect(orders.size).toBeGreaterThan(1);
  });

  it("reuses the provider cache", async () => {
    const cache = memoryCache();
    const first = fakeSearch({ override: (p) => (isJaw(p) ? noResults : undefined) });
    await run(jaws, { search: first.search, cache });
    const again = fakeSearch({ override: (p) => (isJaw(p) ? noResults : undefined) });
    // Provider errors are never cached, so the open-jaws run again; the six one-ways come from the cache.
    const r = await run(jaws, { search: again.search, cache, maxSearches: jaws.length * 2 });
    expect(again.calls.filter((c) => !isJaw(c))).toHaveLength(0);
    expect(r.usable).toHaveLength(6);
  });
});

describe("held prices", () => {
  it("never reach the TripInput", async () => {
    const lowOne = (oneWays[0] as PlannedSearch).id;
    const lowParams = buildSearchParams({ kind: "one_way", legs: (oneWays[0] as PlannedSearch).legs });
    const fake = fakeSearch({
      price: (p) => (cacheKey(p) === cacheKey(lowParams) ? 5 : p.type === "3" ? 1000 : 100),
      extraPrices: (p) => (cacheKey(p) === cacheKey(lowParams) ? [100, 100, 100] : []),
    });
    const r = await run(europe.searches, { search: fake.search });
    expect(r.held.map((p) => p.id)).toEqual([lowOne]);
    expect(r.held[0]?.flags.some((f) => f.severity === "hold")).toBe(true);
    const trip = buildFlightsOnlyTrip(europeDryRun, r.usable);
    const held = r.held[0];
    expect(trip.legs).toHaveLength(oneWays.length - 1);
    expect(trip.legs.some((l) => held?.kind === "one_way" && l.from === held.leg.from && l.to === held.leg.to)).toBe(false);
  });
});

describe("flights-only TripInput", () => {
  it.each([
    ["europe", europeDryRun],
    ["asia", asiaDryRun],
  ])("passes validateInput and generates routes (%s)", async (_name, input) => {
    const plan = planOf(input);
    const fake = fakeSearch();
    const r = await runPlan(plan.searches, { input, maxSearches: 200, search: fake.search });
    const trip = buildFlightsOnlyTrip(input, r.usable);
    expect(validateInput(trip)).toEqual([]);
    const options = generateRouteOptions(trip);
    expect(options.ok).toBe(true);
    expect(trip.travelers).toEqual([{ id: "traveler", name: "Traveler", home: input.home.id }]);
    expect(trip.travelers[0]).not.toHaveProperty("budgetCeiling");
    expect(trip.preferences).toEqual([]);
  });

  it("labels the missing lodging and daily costs synthetic and zero, and keeps flight sources live", async () => {
    const fake = fakeSearch();
    const r = await run(europe.searches, { search: fake.search });
    const trip = buildFlightsOnlyTrip(europeDryRun, r.usable);
    expect(trip.cityCosts).toHaveLength(europeDryRun.cities.length);
    for (const c of trip.cityCosts) {
      for (const q of [c.lodgingPerPersonPerNight, c.dailySpendPerPerson]) {
        expect(q).toMatchObject({ source: "synthetic", provider: FLIGHTS_ONLY_PROVIDER });
        expect(q.price.amountMinor).toBe(0);
      }
    }
    const flightQuotes = [...trip.legs.map((l) => l.pricePerPerson), ...(trip.longHaulFares ?? []).map((f) => f.pricePerPerson)];
    expect(flightQuotes.length).toBeGreaterThan(0);
    for (const q of flightQuotes) {
      expect(q.source).toBe("live");
      expect(q.provider).toBe("serpapi");
      expect(q.price.amountMinor).toBeGreaterThan(0);
    }
  });
});

describe("the API key", () => {
  const KEY = "sk-test-0123456789abcdef";
  let dir = "";
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  it("never appears in cache files, reports or error messages", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "serp-cache-"));
    const cache = diskCache(dir, { now: () => Date.parse("2026-11-07T13:00:00Z") });
    // The provider echoes the key in its body; the client must scrub it before anything is stored.
    const fetchLike = async (url: string) => {
      const params = Object.fromEntries(new URL(url).searchParams) as Record<string, string>;
      const { api_key, ...rest } = params;
      const body = JSON.stringify({ ...(fakeResponse(rest) as object), echoed: { api_key } });
      return { ok: true, status: 200, text: async () => body };
    };
    const r = await run(europe.searches, {
      cache,
      search: async (params) => ({ text: await searchOnce(params, { apiKey: KEY, fetch: fetchLike }), fetchedAt: "2026-11-07T12:00:00.000Z" }),
    });
    expect(r.usable.length).toBeGreaterThan(0);

    const files = readdirSync(dir);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(readFileSync(path.join(dir, f), "utf8")).not.toContain(KEY);

    const options = generateRouteOptions(buildFlightsOnlyTrip(europeDryRun, r.usable));
    const report = renderReport({ name: "europe", generatedAt: "2026-11-07T12:00:00.000Z", input: europeDryRun, plan: europe, run: r, options });
    expect(report).not.toContain(KEY);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("keeps the URL and key out of thrown errors", async () => {
    const messages: string[] = [];
    const attempts = [
      async (url: string): Promise<never> => { throw new Error(`connect failed for ${url}`); },
      async (url: string) => ({ ok: false, status: 502, text: async () => `Bad gateway ${url}` }),
      async (url: string) => ({ ok: false, status: 401, text: async () => { throw new Error(url); } }),
    ];
    for (const fetch of attempts) {
      await searchOnce({ engine: "google_flights" }, { apiKey: KEY, fetch }).catch((e: Error) => messages.push(e.message));
    }
    expect(messages).toHaveLength(3);
    for (const m of messages) {
      expect(m).not.toContain(KEY);
      expect(m).not.toContain("serpapi.com");
      expect(m).not.toContain("api_key");
    }
    const bodyWithKey = JSON.stringify({ error: `Bad request, echoing ${KEY}` });
    const text = await searchOnce({}, { apiKey: KEY, fetch: async () => ({ ok: false, status: 400, text: async () => bodyWithKey }) });
    expect(text).not.toContain(KEY);
  });
});

describe("search parameters and cache key", () => {
  it("builds the live-tested one-way and open-jaw requests", () => {
    const [jaw] = jaws as [PlannedSearch];
    const [ow] = oneWays as [PlannedSearch];
    expect(buildSearchParams({ kind: "one_way", legs: ow.legs })).toEqual({
      engine: "google_flights", currency: "CAD", gl: "ca", hl: "en", adults: "1", travel_class: "1",
      type: "2", departure_id: "BCN", arrival_id: "CDG,ORY", outbound_date: "2026-12-17",
    });
    const first = buildSearchParams({ kind: "multi_city", legs: jaw.legs });
    expect(first).toMatchObject({ type: "3" });
    expect(first).not.toHaveProperty("departure_token");
    expect(JSON.parse(first.multi_city_json as string)).toHaveLength(2);
    expect(buildSearchParams({ kind: "multi_city", legs: jaw.legs, departureToken: "t" }).departure_token).toBe("t");
  });

  it("searches in the trip currency when one is given", async () => {
    const [ow] = oneWays as [PlannedSearch];
    expect(buildSearchParams({ kind: "one_way", legs: ow.legs, currency: "USD" }).currency).toBe("USD");
    const fake = fakeSearch();
    await run([ow, jaws[0] as PlannedSearch], { search: fake.search, currency: "USD" });
    expect(fake.calls.length).toBeGreaterThan(0);
    expect(fake.calls.every((c) => c.currency === "USD")).toBe(true);
  });

  it("keys ignore api_key and parameter order", () => {
    expect(cacheKey({ a: "1", b: "2" })).toBe(cacheKey({ b: "2", a: "1", api_key: "secret" }));
    expect(cacheKey({ a: "1" })).not.toBe(cacheKey({ a: "2" }));
  });
});

describe("report", () => {
  it("labels an alternate airport as ground trip not included", async () => {
    // Index 1 picks YYZ at home (and FCO-side alternates), the primary is YOW.
    const fake = fakeSearch({ airportIndex: 1 });
    const r = await run(europe.searches, { search: fake.search });
    const options = generateRouteOptions(buildFlightsOnlyTrip(europeDryRun, r.usable));
    const report = renderReport({ name: "europe", generatedAt: "2026-11-07T12:00:00.000Z", input: europeDryRun, plan: europe, run: r, options });
    expect(report).toContain("ground trip to ottawa not included (YYZ is not the primary airport YOW)");
    expect(report).toMatch(/Flights only\. Lodging, daily costs, bags and ground transfers are excluded/);
    expect(report).toContain("City-to-city dates are approximate");

    const primary = await run(europe.searches, { search: fakeSearch().search });
    const quiet = renderReport({ name: "europe", generatedAt: "x", input: europeDryRun, plan: europe, run: primary, options: generateRouteOptions(buildFlightsOnlyTrip(europeDryRun, primary.usable)) });
    expect(quiet).not.toContain("ground trip to ottawa not included");
  });
});
