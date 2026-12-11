import { describe, expect, it } from "vitest";
import { leg, quote } from "../../../tests/helpers/builders";
import { money } from "../money/money";
import type { Leg, PreferenceBoard, TripInput } from "../trip/types";
import { generateRouteOptions } from "./generate";
import { redactOptionsForViewer } from "./redact";
import { paretoFront, selectAlternatives } from "./select";
import type { AlternativeLabel, RouteAlternative, RoutePlan } from "./types";

interface CityDef {
  id: string;
  nights: number;
  perNight: number;
}

interface Spec {
  cities: CityDef[];
  /** Directed intercity edges; every other pair is marked unavailable. */
  edges: [string, string][];
  windowNights: number;
  boards?: PreferenceBoard[];
  travelers?: string[];
  ceilings?: Record<string, number>;
  mustInclude?: string[];
  legacy?: TripInput["preferences"];
  maxAlternatives?: number;
}

const routeName = (a: RouteAlternative) => (JSON.parse(a.route.id) as string[]).join(">");
const names = (alts: RouteAlternative[]) => alts.map(routeName);
const labelsOf = (alts: RouteAlternative[]): Record<string, AlternativeLabel[]> => Object.fromEntries(alts.map((a) => [routeName(a), a.labels]));
const allLabels = (alts: RouteAlternative[]) => alts.flatMap((a) => a.labels);

/** Equal travel time everywhere, $100 each way home, free intercity legs, so costs are lodging plus $200. */
function build(spec: Spec): TripInput {
  const travelers = spec.travelers ?? ["A", "B", "C", "D"];
  const legs: Leg[] = [];
  for (const c of spec.cities) legs.push(leg("H", c.id, 60, 100), leg(c.id, "H", 60, 100));
  for (const [from, to] of spec.edges) legs.push(leg(from, to, 60, 0));
  const edgeKey = new Set(spec.edges.map(([f, t]) => `${f}>${t}`));
  const unavailablePairs = spec.cities.flatMap((a) =>
    spec.cities.filter((b) => a.id !== b.id && !edgeKey.has(`${a.id}>${b.id}`)).map((b) => ({ from: a.id, to: b.id })),
  );
  const end = new Date("2027-06-01T00:00:00Z");
  end.setUTCDate(end.getUTCDate() + spec.windowNights);
  const input: TripInput = {
    currency: "CAD",
    startDate: "2027-06-01",
    endDate: end.toISOString().slice(0, 10),
    cities: spec.cities.map((c) => ({ id: c.id, name: c.id, minNights: c.nights, maxNights: c.nights })),
    travelers: travelers.map((t) => {
      const ceiling = spec.ceilings?.[t];
      return ceiling === undefined ? { id: t, name: t, home: "H" } : { id: t, name: t, home: "H", budgetCeiling: money(ceiling * 100, "CAD") };
    }),
    legs,
    unavailablePairs,
    cityCosts: spec.cities.map((c) => ({ cityId: c.id, lodgingPerPersonPerNight: quote(c.perNight), dailySpendPerPerson: quote(0) })),
    fixedEvents: [],
    preferences: spec.legacy ?? [],
  };
  if (spec.boards) input.preferenceBoards = spec.boards;
  if (spec.mustInclude) input.mustInclude = spec.mustInclude;
  if (spec.maxAlternatives !== undefined) input.maxAlternatives = spec.maxAlternatives;
  return input;
}

const board = (travelerId: string, loveIt: string[], sure: string[] = [], pass: string[] = []): PreferenceBoard => ({ travelerId, loveIt, sure, pass });

function run(input: TripInput) {
  const r = generateRouteOptions(input);
  if (!r.ok) throw new Error(`expected ok: ${JSON.stringify(r.errors)}`);
  return r;
}

// Three travelers love Tokyo then Kyoto, one loves Osaka. Only K>T and O>T exist as two-city paths.
const minority = (over: Partial<Spec> = {}): Spec => ({
  cities: [
    { id: "K", nights: 2, perNight: 200 },
    { id: "O", nights: 2, perNight: 75 },
    { id: "T", nights: 2, perNight: 250 },
  ],
  edges: [
    ["K", "T"],
    ["O", "T"],
  ],
  windowNights: 6,
  boards: [board("A", ["T", "K"]), board("B", ["T", "K"]), board("C", ["T", "K"]), board("D", ["O"])],
  ceilings: { D: 651 },
  ...over,
});

describe("More Balanced and Within Budget", () => {
  it("returns Most Wanted, the budget anchor and a More Balanced route", () => {
    const r = run(build(minority()));
    expect(names(r.alternatives)).toEqual(["K>T", "O", "O>T"]);
    expect(labelsOf(r.alternatives)).toEqual({
      "K>T": ["most_wanted"],
      O: ["within_budget", "cheapest", "least_travel"],
      "O>T": ["more_balanced"],
    });
    const [mw, anchor, bal] = r.alternatives.map((a) => a.route);
    expect(mw!.metrics.satisfaction).toBe(18);
    expect(bal!.metrics.satisfaction).toBe(16);
    expect(mw!.metrics.groupTotal.amountMinor).toBe(4 * 110_000);
    expect(bal!.metrics.groupTotal.amountMinor).toBe(4 * 85_000);
    expect(anchor!.metrics.groupTotal.amountMinor).toBe(4 * 35_000);
    expect(bal!.metrics.overBudgetCount).toBe(1);
  });

  it("lets only the owner see their own overage", () => {
    const r = run(build(minority()));
    const forA = redactOptionsForViewer(r, "A");
    const forD = redactOptionsForViewer(r, "D");
    if (!forA.ok || !forD.ok) throw new Error("expected ok");
    const balA = forA.alternatives[2]!.route;
    const balD = forD.alternatives[2]!.route;
    expect(JSON.stringify(balA)).not.toContain("headroom");
    expect(JSON.stringify(balA)).not.toContain("isOverBudget\":true");
    expect(balD.travelerCosts.find((c) => c.travelerId === "D")?.headroom?.amountMinor).toBe(-19_900);
    expect(JSON.stringify(forA)).not.toContain("65100");
  });

  it("returns a dominated More Balanced route and labels it, not pareto_alternative", () => {
    const input = build({
      cities: ["K", "O", "S", "T"].map((id) => ({ id, nights: 2, perNight: 100 })),
      edges: [
        ["K", "T"],
        ["O", "T"],
      ],
      windowNights: 8,
      boards: [board("A", ["T", "K"]), board("B", ["T", "K"]), board("C", ["O"]), board("D", [], ["T", "K", "O", "S"])],
    });
    const r = run(input);
    const labels = labelsOf(r.alternatives);
    expect(r.alternatives[0]!.route.metrics.satisfaction).toBeCloseTo(40 / 3, 10);
    expect(labels["O>T"]).toEqual(["more_balanced"]);
    const bal = r.alternatives.find((a) => routeName(a) === "O>T")!;
    expect(bal.route.metrics.satisfaction).toBeCloseTo(38 / 3, 10);
    expect(allLabels(r.alternatives)).not.toContain("within_budget");
    expect(r.paretoCount).toBeLessThan(r.feasibleCount);
    // The route really is dominated: it never reaches the original Pareto front.
    const all = generateRouteOptions({ ...input, maxAlternatives: 50 });
    if (!all.ok) throw new Error("expected ok");
    const front = paretoFront(all.alternatives.map((a) => a.route));
    expect(front.some((f) => f.id === bal.route.id)).toBe(false);
  });

  it("omits more_balanced when no optional Love it card exists, the card is pinned, or only legacy scores exist", () => {
    const none = run(build(minority({ boards: [board("A", [], ["T", "K", "O"])] })));
    expect(allLabels(none.alternatives)).not.toContain("more_balanced");

    const pinned = run(build(minority({ mustInclude: ["O"] })));
    expect(allLabels(pinned.alternatives)).not.toContain("more_balanced");

    const legacy = ["A", "B", "C", "D"].map((t) => ({ travelerId: t, cityId: "O", score: 2 as const }));
    const legacyOnly = run(build(minority({ boards: undefined, legacy })));
    expect(allLabels(legacyOnly.alternatives)).not.toContain("more_balanced");
  });

  it("omits more_balanced when Most Wanted already covers everyone who has a favourite", () => {
    const r = run(build(minority({ boards: [board("A", ["T"]), board("B", ["T"]), board("C", ["T"]), board("D", ["T"])] })));
    expect(allLabels(r.alternatives)).not.toContain("more_balanced");
  });

  describe("score margin", () => {
    // One night per city so every point is an integer. Five travelers, so the margin is 5 points.
    // A loves X, B and C love Y; legacy scores lift X for everyone who has not placed it on a board.
    const spec = (e: 1 | 2): Spec =>
      ({
        cities: [
          { id: "X", nights: 1, perNight: 10 },
          { id: "Y", nights: 1, perNight: 10 },
        ],
        edges: [],
        windowNights: 1,
        travelers: ["A", "B", "C", "D", "E"],
        boards: [board("A", ["X"]), board("B", ["Y"]), board("C", ["Y"])],
        legacy: [
          { travelerId: "B", cityId: "X", score: 2 },
          { travelerId: "C", cityId: "X", score: 2 },
          { travelerId: "D", cityId: "X", score: 2 },
          { travelerId: "E", cityId: "X", score: e },
        ],
      }) satisfies Spec;

    it("admits a candidate exactly N points below Most Wanted", () => {
      const r = run(build(spec(1)));
      const x = r.alternatives.find((a) => routeName(a) === "X")!;
      const y = r.alternatives.find((a) => routeName(a) === "Y")!;
      expect(x.route.metrics.satisfaction - y.route.metrics.satisfaction).toBe(5);
      expect(y.labels).toContain("more_balanced");
    });

    it("rejects a candidate one point beyond N", () => {
      const r = run(build(spec(2)));
      expect(allLabels(r.alternatives)).not.toContain("more_balanced");
    });
  });
});

// Pass guard and tie-breaks are checked on hand-built plans so every score is exact.
function plan(id: string, over: { sat: number; dollars?: number; minutes?: number }): RoutePlan {
  const cityIds = id.split(">");
  const dollars = over.dollars ?? 1000;
  return {
    id: JSON.stringify(cityIds),
    startDate: "2027-06-01",
    endDate: "2027-06-05",
    totalNights: cityIds.length,
    stops: cityIds.map((cityId, i) => ({ cityId, nights: 1, firstNight: i, checkIn: "", checkOut: "" })),
    intercityLegs: [],
    travelerCosts: [],
    metrics: {
      startDate: "2027-06-01",
      endDate: "2027-06-05",
      totalNights: cityIds.length,
      totalCostPerTraveler: [],
      groupTotal: money(dollars * 100, "CAD"),
      totalTravelMinutes: over.minutes ?? 100,
      transfers: cityIds.length - 1,
      satisfaction: over.sat,
      citiesIncluded: cityIds,
      citiesExcluded: [],
      estimatedLegs: [],
      priceSources: ["synthetic"],
    },
  };
}

function inputFor(boards: PreferenceBoard[], legacy: TripInput["preferences"] = [], n = 4): TripInput {
  return {
    currency: "CAD",
    startDate: "2027-06-01",
    endDate: "2027-06-09",
    cities: [],
    travelers: ["A", "B", "C", "D", "E"].slice(0, n).map((id) => ({ id, name: id, home: "H" })),
    legs: [],
    cityCosts: [],
    fixedEvents: [],
    preferences: legacy,
    preferenceBoards: boards,
  };
}

const pick = (input: TripInput, routes: RoutePlan[], max = 5) => selectAlternatives(input, routes, max).alternatives;
const balancedId = (alts: RouteAlternative[]) => alts.find((a) => a.labels.includes("more_balanced"))?.route.id;

describe("More Balanced Pass guard and tie-breaks", () => {
  // X is loved by A and B; Y by C and D. M is X (higher score); candidates cover more people via Y and Z.
  const boards = (extra: Partial<Record<string, PreferenceBoard>> = {}) => [
    extra.A ?? board("A", ["X"]),
    extra.B ?? board("B", ["X"]),
    extra.C ?? board("C", ["Y"]),
    extra.D ?? board("D", ["Y", "Z"]),
  ];
  const routes = [plan("X", { sat: 10 }), plan("Y>Z", { sat: 8, dollars: 900 })];

  it("selects a better-covering route within the margin and without extra Passes", () => {
    // M=X covers A,B (2). Y>Z covers C,D (2): tie, so nothing qualifies.
    expect(balancedId(pick(inputFor(boards()), routes))).toBeUndefined();
    // Give B a second favourite in Y>Z so Y>Z covers A? A loves only X; make C,D,B love Y/Z: coverage 3 > 2.
    const three = boards({ B: board("B", ["X", "Y"]) });
    expect(balancedId(pick(inputFor(three), routes))).toBe(JSON.stringify(["Y", "Z"]));
  });

  it("rejects a candidate that adds a Pass pair, counting a Pass card of weight -1 once", () => {
    const loving = boards({ B: board("B", ["X", "Y"]) });
    // A's Pass zone holds two cards, so Y is the first (-1.0) card. One pair, no matter the nights.
    const withPass = loving.map((b) => (b.travelerId === "A" ? board("A", ["X"], [], ["Y", "W"]) : b));
    expect(balancedId(pick(inputFor(withPass), routes))).toBeUndefined();
  });

  it("counts a legacy -2 as a Pass and lets a board card override it for the same pair", () => {
    const loving = boards({ B: board("B", ["X", "Y"]) });
    const legacyPass = [{ travelerId: "A", cityId: "Y", score: -2 as const }];
    expect(balancedId(pick(inputFor(loving, legacyPass), routes))).toBeUndefined();
    // A board placement for the same pair replaces the legacy -2.
    const overridden = loving.map((b) => (b.travelerId === "A" ? board("A", ["X"], ["Y"]) : b));
    expect(balancedId(pick(inputFor(overridden, legacyPass), routes))).toBe(JSON.stringify(["Y", "Z"]));
  });

  it("does not count a Pass that Most Wanted also includes", () => {
    const loving = boards({ B: board("B", ["X", "Y"]) });
    const shared = [{ travelerId: "A", cityId: "X", score: -2 as const }, { travelerId: "A", cityId: "Y", score: -2 as const }];
    // A's board places X (override), so only Y stays a legacy Pass: Y>Z has one, X none. Rejected.
    expect(balancedId(pick(inputFor(loving, shared), routes))).toBeUndefined();
  });

  it("breaks coverage ties on score, then cost, then travel time, then id", () => {
    const loving = boards({ B: board("B", ["X", "Y"]), A: board("A", ["X", "P", "Q"]) });
    const base = plan("X", { sat: 10 });
    const rich = plan("Y>P", { sat: 9, dollars: 900 });
    const poor = plan("Y>Q", { sat: 8, dollars: 100 });
    const input = inputFor(loving);
    expect(balancedId(pick(input, [base, rich, poor]))).toBe(rich.id);
    const cheaper = plan("Y>Q", { sat: 9, dollars: 800 });
    expect(balancedId(pick(input, [base, rich, cheaper]))).toBe(cheaper.id);
    const faster = plan("Y>Q", { sat: 9, dollars: 900, minutes: 50 });
    expect(balancedId(pick(input, [base, rich, faster]))).toBe(faster.id);
    const same = plan("Y>Q", { sat: 9, dollars: 900 });
    expect(balancedId(pick(input, [base, same, rich]))).toBe(rich.id.localeCompare(same.id) < 0 ? rich.id : same.id);
  });
});

describe("caps, priorities and small groups", () => {
  it("cap 1 keeps Most Wanted only", () => {
    expect(names(run(build(minority({ maxAlternatives: 1 }))).alternatives)).toEqual(["K>T"]);
  });

  it("cap 2 prefers the budget anchor over More Balanced", () => {
    const r = run(build(minority({ maxAlternatives: 2 })));
    expect(names(r.alternatives)).toEqual(["K>T", "O"]);
    expect(allLabels(r.alternatives)).not.toContain("more_balanced");
  });

  it("with no ceiling there is no anchor and More Balanced takes the second slot", () => {
    const r = run(build(minority({ ceilings: {}, maxAlternatives: 2 })));
    expect(names(r.alternatives)).toEqual(["K>T", "O>T"]);
    expect(allLabels(r.alternatives)).not.toContain("within_budget");
  });

  it("cap 4 keeps the three priority routes first and never duplicates a route", () => {
    const r = run(build(minority({ maxAlternatives: 4 })));
    expect(new Set(names(r.alternatives)).size).toBe(r.alternatives.length);
    expect(names(r.alternatives).slice(0, 3)).toEqual(["K>T", "O", "O>T"]);
  });

  it("keeps paretoCount as the size of the original front", () => {
    const small = run(build(minority({ ceilings: {}, maxAlternatives: 2 })));
    const large = run(build(minority({ ceilings: {}, maxAlternatives: 9 })));
    expect(small.paretoCount).toBe(large.paretoCount);
    expect(small.alternatives).toHaveLength(2);
  });

  it("never reads a private budget with fewer than three travelers", () => {
    const two = (ceilings: Record<string, number>): Spec =>
      minority({ travelers: ["A", "D"], boards: [board("A", ["T", "K"]), board("D", ["O"])], ceilings });
    const tight = run(build(two({ D: 651 })));
    const loose = run(build(two({ D: 90_000_000 })));
    const none = run(build(two({})));
    expect(names(tight.alternatives)).toEqual(names(none.alternatives));
    expect(names(loose.alternatives)).toEqual(names(none.alternatives));
    expect(tight.alternatives.map((a) => a.labels)).toEqual(none.alternatives.map((a) => a.labels));
    expect(allLabels(tight.alternatives)).not.toContain("within_budget");
    const viewer = redactOptionsForViewer(tight, "A");
    if (!viewer.ok) throw new Error("expected ok");
    for (const a of viewer.alternatives) expect(a.route.metrics.overBudgetCount).toBeUndefined();
  });

  it("selects the same routes when city and leg input order is shuffled", () => {
    const input = build(minority());
    const shuffled: TripInput = {
      ...input,
      cities: [...input.cities].reverse(),
      legs: [...input.legs].reverse(),
      cityCosts: [...input.cityCosts].reverse(),
    };
    expect(names(run(shuffled).alternatives)).toEqual(names(run(input).alternatives));
  });
});
