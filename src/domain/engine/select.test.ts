import { describe, expect, it } from "vitest";
import { money } from "../money/money";
import type { TripInput } from "../trip/types";
import { paretoFront, selectAlternatives } from "./select";
import type { RoutePlan } from "./types";

// Routes here are hand-built, so the trip input only needs travelers; budgets and boards are absent.
const input = (n = 1): TripInput => ({
  currency: "CAD",
  startDate: "2027-06-01",
  endDate: "2027-06-09",
  cities: [],
  travelers: Array.from({ length: n }, (_, i) => ({ id: `T${i}`, name: `T${i}`, home: "H" })),
  legs: [],
  cityCosts: [],
  fixedEvents: [],
  preferences: [],
});
const pickAlternatives = (routes: RoutePlan[], max: number) => selectAlternatives(input(), routes, max).alternatives;
// One traveler has ranked a city, so satisfaction means something and Most wanted is shown.
const ranked = (): TripInput => ({ ...input(), preferenceBoards: [{ travelerId: "T0", loveIt: ["C"], sure: [], pass: [] }] });
const pickRanked = (routes: RoutePlan[], max: number) => selectAlternatives(ranked(), routes, max).alternatives;

function plan(id: string, dollars: number, minutes: number, satisfaction: number): RoutePlan {
  const cityIds = id.split(">");
  return {
    id,
    startDate: "2027-06-01",
    endDate: "2027-06-05",
    totalNights: cityIds.length * 2,
    stops: cityIds.map((cityId, i) => ({ cityId, nights: 2, firstNight: i * 2, checkIn: "", checkOut: "" })),
    intercityLegs: [],
    travelerCosts: [],
    metrics: {
      startDate: "2027-06-01",
      endDate: "2027-06-05",
      totalNights: cityIds.length * 2,
      totalCostPerTraveler: [],
      groupTotal: money(dollars * 100, "CAD"),
      totalTravelMinutes: minutes,
      transfers: cityIds.length - 1,
      satisfaction,
      citiesIncluded: cityIds,
      citiesExcluded: [],
      estimatedLegs: [],
      priceSources: ["synthetic"],
    },
  };
}

describe("paretoFront", () => {
  const cheap = plan("A>B", 1000, 600, 5);
  const wanted = plan("A>C", 2000, 700, 20);
  const fast = plan("B>C", 1500, 100, 8);
  const dominated = plan("C>B", 2500, 800, 1);

  it("drops dominated routes and keeps trade-offs", () => {
    const front = paretoFront([dominated, cheap, wanted, fast]);
    expect(front.map((r) => r.id).sort()).toEqual(["A>B", "A>C", "B>C"]);
  });

  it("keeps routes that tie on every metric", () => {
    const twin = plan("B>A", 1000, 600, 5);
    expect(paretoFront([cheap, twin])).toHaveLength(2);
  });
});

describe("selectAlternatives (objective labels)", () => {
  it("labels cheapest, most_wanted and least_travel as different routes", () => {
    const picks = pickRanked([plan("A>B", 1000, 600, 5), plan("A>C", 2000, 700, 20), plan("B>C", 1500, 100, 8)], 3);
    const byLabel = Object.fromEntries(picks.flatMap((p) => p.labels.map((l) => [l, p.route.id])));
    expect(byLabel).toEqual({ cheapest: "A>B", most_wanted: "A>C", least_travel: "B>C" });
  });

  it("dedupes when one route wins every label, then adds the dominated route as the runner up", () => {
    const best = plan("A>B", 100, 10, 50);
    const worse = plan("A>C", 200, 20, 10);
    expect(pickRanked([best, worse], 3)).toEqual([
      { route: best, labels: ["most_wanted", "cheapest", "least_travel"] },
      { route: worse, labels: ["runner_up"] },
    ]);
  });

  it("fills spare slots with a different Pareto route", () => {
    const front = [
      plan("A>B", 100, 10, 50),
      plan("A>B>C", 90, 30, 40),
      plan("D>E", 120, 5, 45),
      plan("A>D", 110, 20, 60),
      plan("A>E", 105, 15, 55),
    ];
    const picks = pickAlternatives(front, 5);
    expect(new Set(picks.map((p) => p.route.id)).size).toBe(picks.length);
    expect(picks.some((p) => p.labels.includes("pareto_alternative"))).toBe(true);
  });

  it("honours maxAlternatives", () => {
    const front = [plan("A>B", 1000, 600, 5), plan("A>C", 2000, 700, 20), plan("B>C", 1500, 100, 8)];
    expect(pickRanked(front, 2)).toHaveLength(2);
    expect(pickRanked(front, 1).map((p) => p.route.id)).toEqual(["A>C"]);
  });

  it("shows no most_wanted label and reserves no slot when nobody has ranked", () => {
    const front = [plan("A>B", 1000, 600, 5), plan("A>C", 2000, 700, 5), plan("B>C", 1500, 100, 5)];
    const picks = pickAlternatives(front, 3);
    expect(picks.flatMap((p) => p.labels)).not.toContain("most_wanted");
    expect(picks.map((p) => p.route.id).sort()).toEqual(["A>B", "B>C"]);
    expect(pickAlternatives(front, 1).map((p) => p.route.id)).toEqual(["A>B"]);
  });

  it("ignores a ranking that only covers pinned cities, and a zero legacy score", () => {
    const front = [plan("A>B", 1000, 600, 5), plan("B>C", 1500, 100, 5)];
    const pinned: TripInput = { ...ranked(), mustInclude: ["C"] };
    const zero: TripInput = { ...input(), preferences: [{ travelerId: "T0", cityId: "C", score: 0 }] };
    for (const i of [pinned, zero]) {
      expect(selectAlternatives(i, front, 3).alternatives.flatMap((p) => p.labels)).not.toContain("most_wanted");
    }
  });

  it("brings most_wanted back once one member has ranked", () => {
    const front = [plan("A>B", 1000, 600, 5), plan("B>C", 1500, 100, 9)];
    expect(pickRanked(front, 3).flatMap((p) => p.labels)).toContain("most_wanted");
    const legacy: TripInput = { ...input(), preferences: [{ travelerId: "T0", cityId: "C", score: 2 }] };
    expect(selectAlternatives(legacy, front, 3).alternatives.flatMap((p) => p.labels)).toContain("most_wanted");
  });
});

describe("runner up", () => {
  const top = plan("A>B", 100, 10, 50);

  it("adds the cheapest dominated route with a different order when the front has one route", () => {
    const dear = plan("A>C", 300, 40, 5);
    const cheaper = plan("B>A", 200, 30, 5);
    const picks = pickAlternatives([top, dear, cheaper], 3);
    expect(picks.map((p) => p.route.id)).toEqual(["A>B", "B>A"]);
    expect(picks[1]?.labels).toEqual(["runner_up"]);
  });

  it("breaks cost ties by least travel", () => {
    const slow = plan("A>C", 200, 90, 5);
    const quick = plan("B>A", 200, 30, 5);
    expect(pickAlternatives([top, slow, quick], 3).map((p) => p.route.id)).toEqual(["A>B", "B>A"]);
  });

  it("prefers a different order, and falls back to a different night split when there is none", () => {
    const shifted = { ...plan("A>B", 150, 15, 40), id: "A>B#nights", stops: top.stops.map((s, i) => ({ ...s, nights: i === 0 ? 3 : 1 })) };
    const other = plan("B>A", 400, 50, 5);
    expect(pickAlternatives([top, shifted, other], 3).map((p) => p.route.id)).toEqual(["A>B", "B>A"]);
    const picks = pickAlternatives([top, shifted], 3);
    expect(picks.map((p) => p.route.id)).toEqual(["A>B", "A>B#nights"]);
    expect(picks[1]?.labels).toEqual(["runner_up"]);
  });

  it("leaves a front of two or more unchanged", () => {
    const fast = plan("B>C", 150, 5, 50);
    const dominated = plan("C>A", 900, 99, 1);
    const picks = pickAlternatives([top, fast, dominated], 3);
    expect(picks.map((p) => p.route.id).sort()).toEqual(["A>B", "B>C"]);
    expect(picks.every((p) => !p.labels.includes("runner_up"))).toBe(true);
  });

  it("shows one route, with no padding, when only one feasible plan exists", () => {
    const picks = pickAlternatives([top], 3);
    expect(picks).toHaveLength(1);
    expect(picks[0]?.labels).not.toContain("runner_up");
  });
});
