import { describe, expect, it } from "vitest";
import { generateRouteOptions } from "@/domain/engine/generate";
import { validateInput } from "@/domain/engine/validate";
import { europeDryRun } from "@/domain/planner/catalog";
import { planSearches } from "@/domain/planner/plan";
import type { PlannedSearch } from "@/domain/planner/types";
import { HOME, describe as describeSearch, eu27, eu27Provider, eu27Trip, manchesterTimesOut } from "./eu27.fixtures";
import { runPlan } from "./run";
import { fakeSearch } from "./run.fixtures";
import { SerpApiTimeoutError } from "./serpapi/client";
import type { SearchParams } from "./serpapi/client";

const planOf = (input: Parameters<typeof planSearches>[0]) => {
  const p = planSearches(input);
  if (!p.ok) throw new Error("planner rejected the fixture");
  return p;
};
const europe = planOf(europeDryRun);
const run = (plan: PlannedSearch[], input: typeof europeDryRun, search: (p: SearchParams) => Promise<{ text: string; fetchedAt: string }>, maxSearches = 100) =>
  runPlan(plan, { input, maxSearches, search });

describe("retry of timed-out home searches", () => {
  it("retries a long-haul search once and keeps the answer when it recovers", async () => {
    const inner = fakeSearch();
    const jaw = europe.searches.find((s) => s.id.startsWith("oj:")) as PlannedSearch;
    let slow = 1;
    const r = await run(europe.searches, europeDryRun, async (p) => {
      if (p.type === "3" && !p.departure_token && JSON.parse(p.multi_city_json as string)[0].arrival_id === jaw.legs[0]?.to.join(",") && JSON.parse(p.multi_city_json as string)[1].departure_id === jaw.legs[1]?.from.join(",") && slow-- > 0) {
        inner.calls.push(p);
        throw new SerpApiTimeoutError(15_000);
      }
      return inner.search(p);
    });
    expect(r.usable.some((p) => p.id === jaw.id)).toBe(true);
    expect(r.missing.some((m) => m.id === jaw.id)).toBe(false);
    expect(r.notes).toContain(`${jaw.id} timed out and was tried once more`);
  });

  it("tries a search that keeps timing out exactly twice, and never retries an intercity search", async () => {
    const inner = fakeSearch();
    const intercity = europe.searches.find((s) => s.purpose === "intercity") as PlannedSearch;
    const jaw = europe.searches.find((s) => s.id.startsWith("oj:")) as PlannedSearch;
    const hits = new Map<string, number>();
    const r = await run(europe.searches, europeDryRun, async (p) => {
      const key = JSON.stringify(p);
      const isIntercity = p.type === "2" && p.departure_id === intercity.legs[0]?.from.join(",") && p.arrival_id === intercity.legs[0]?.to.join(",");
      const isJaw = p.type === "3" && !p.departure_token && JSON.parse(p.multi_city_json as string)[0].arrival_id === jaw.legs[0]?.to.join(",") && JSON.parse(p.multi_city_json as string)[1].departure_id === jaw.legs[1]?.from.join(",");
      if (isIntercity || isJaw) {
        hits.set(key, (hits.get(key) ?? 0) + 1);
        inner.calls.push(p);
        throw new SerpApiTimeoutError(15_000);
      }
      return inner.search(p);
    });
    const counts = [...hits.values()];
    expect(counts.sort()).toContain(1);
    expect(counts.filter((n) => n === 2)).toHaveLength(1);
    expect(counts.every((n) => n <= 2)).toBe(true);
    expect(r.missing.some((m) => m.id === jaw.id && m.detail.startsWith("timed out"))).toBe(true);
  });

  it("does not retry a no-results answer", async () => {
    const noResults = JSON.stringify({ error: "Google Flights hasn't returned any results for this query." });
    const fake = fakeSearch({ override: (p) => (p.type === "2" ? undefined : noResults) });
    const r = await run(europe.searches, europeDryRun, fake.search);
    expect(r.notes.some((n) => n.includes("tried once more"))).toBe(false);
  });
});

describe("wider home fallback", () => {
  /** Every YOW search times out except one-ways to and from Paris and Barcelona, so only the wider fallback can price two end pairs. */
  const slowExceptTwo = (d: ReturnType<typeof describeSearch>) => {
    if (d.kind === "fare") return true;
    const homeLeg = d.from === HOME || d.to === HOME;
    const other = d.from === HOME ? d.to : d.from;
    return homeLeg && other !== "barcelona" && other !== "paris";
  };

  it("leaves two end pairs priced when a city's every search times out", async () => {
    const plan = planOf(eu27);
    const inner = fakeSearch();
    const r = await run(plan.searches, eu27, async (p) => {
      if (slowExceptTwo(describeSearch(p))) {
        inner.calls.push(p);
        throw new SerpApiTimeoutError(15_000);
      }
      return inner.search(p);
    });
    const wider = r.notes.filter((n) => n.includes("wider home fallback"));
    expect(wider.length).toBeGreaterThan(0);
    expect(wider.every((n) => /hub tier \d/.test(n))).toBe(true);
    const homeLegs = r.usable.filter((p) => p.kind === "one_way" && (p.leg.from === HOME || p.leg.to === HOME));
    const outs = new Set(homeLegs.flatMap((p) => (p.kind === "one_way" && p.leg.from === HOME ? [p.leg.to] : [])));
    const backs = new Set(homeLegs.flatMap((p) => (p.kind === "one_way" && p.leg.to === HOME ? [p.leg.from] : [])));
    const pairs = [...outs].flatMap((a) => [...backs].filter((b) => b !== a).map((b) => `${a}>${b}`));
    expect(pairs.length).toBeGreaterThanOrEqual(2);
  });

  it("adds at most two cities and stays inside the search cap", async () => {
    const plan = planOf(eu27);
    for (const cap of [4, 8, 12, 16, 24, 40]) {
      const fake = eu27Provider(() => true);
      const r = await run(plan.searches, eu27, fake.search, cap);
      expect(fake.calls.length).toBeLessThanOrEqual(cap);
      expect(r.paidCalls).toBe(fake.calls.length);
      const cities = new Set(r.notes.filter((n) => n.includes("wider home fallback")).map((n) => /ow:(?:home>)?(\w+?)(?:>home)?:/.exec(n)?.[1]));
      expect(cities.size).toBeLessThanOrEqual(2);
    }
  });

  it("adds no search when two end pairs are already priced", async () => {
    const fake = fakeSearch();
    const r = await run(europe.searches, europeDryRun, fake.search);
    expect(r.notes).toEqual([]);
    const expected = europe.searches.reduce((n, s) => n + (s.kind === "open_jaw" ? 2 : 1), 0);
    expect(fake.calls).toHaveLength(expected);
  });
});

describe("eu 27 replay from the saved quotes", () => {
  it("shows two or more routes with Manchester timing out", async () => {
    const plan = planOf(eu27);
    const fake = eu27Provider(manchesterTimesOut);
    const r = await run(plan.searches, eu27, fake.search);
    // The real run priced 15 searches and lost the 5 Manchester ones.
    expect(r.usable).toHaveLength(15);
    expect(r.missing.map((m) => m.id).sort()).toEqual(
      ["ex:paris>manchester", "oj:manchester>barcelona", "oj:manchester>milan", "ow:barcelona>manchester", `ow:${HOME}>manchester`].sort(),
    );
    const trip = eu27Trip(r.usable);
    expect(validateInput(trip)).toEqual([]);
    const options = generateRouteOptions(trip);
    expect(options.ok).toBe(true);
    if (!options.ok) return;
    const shown = options.alternatives.map((a) => ({ order: a.route.stops.map((s) => s.cityId).join(">"), labels: a.labels }));
    console.info("eu27 replay", JSON.stringify({ feasible: options.feasibleCount, pareto: options.paretoCount, shown }));
    expect(options.alternatives.length).toBeGreaterThanOrEqual(2);
    expect(new Set(shown.map((s) => s.order)).size).toBe(shown.length);
  });
});
