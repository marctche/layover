import { describe, expect, it } from "vitest";
import {
  generateRouteOptions,
  redactForViewer,
  redactOptionsForViewer,
  redactSimulationForViewer,
  scorePreferenceBoard,
  simulateChange,
  type PreferenceBoard,
  type TripInput,
} from "@/domain";
import { money } from "@/domain/money/money";
import { leg, quote } from "./helpers/builders";

const CAD = "CAD";

const est = (dollars: number) => ({
  price: money(dollars * 100, CAD),
  source: "estimate" as const,
  provider: "city-defaults",
});

function asiaAprilTrip(): TripInput {
  return {
    currency: CAD,
    startDate: "2027-04-06",
    endDate: "2027-04-24", // 18 nights outer window
    cities: [
      { id: "tokyo", name: "Tokyo", minNights: 4, maxNights: 6 },
      { id: "seoul", name: "Seoul", minNights: 3, maxNights: 5 },
      { id: "beijing", name: "Beijing", minNights: 3, maxNights: 5 },
      { id: "hongkong", name: "Hong Kong", minNights: 3, maxNights: 4 },
      { id: "taipei", name: "Taipei", minNights: 2, maxNights: 4 },
    ],
    travelers: [
      { id: "alex", name: "Alex", home: "YYZ", budgetCeiling: money(500_000, CAD) },
      { id: "bea", name: "Bea", home: "YYZ", budgetCeiling: money(350_000, CAD) },
      { id: "chen", name: "Chen", home: "YYZ", budgetCeiling: money(450_000, CAD) },
    ],
    legs: [
      leg("YYZ", "tokyo", 780, 900),
      leg("tokyo", "YYZ", 780, 900),
      leg("YYZ", "seoul", 800, 880),
      leg("seoul", "YYZ", 800, 880),
      leg("YYZ", "hongkong", 900, 950),
      leg("hongkong", "YYZ", 900, 950),
      leg("taipei", "YYZ", 850, 910),
      leg("tokyo", "seoul", 130, 190),
      leg("seoul", "tokyo", 130, 190),
      leg("seoul", "beijing", 120, 180),
      leg("beijing", "seoul", 120, 180),
      leg("beijing", "hongkong", 220, 240),
      leg("hongkong", "beijing", 220, 240),
      leg("tokyo", "beijing", 240, 320),
      leg("beijing", "tokyo", 240, 320),
      leg("seoul", "hongkong", 215, 290),
      leg("hongkong", "seoul", 215, 290),
      leg("hongkong", "taipei", 100, 150),
    ],
    cityCosts: [
      { cityId: "tokyo", lodgingPerPersonPerNight: est(100), dailySpendPerPerson: est(80) },
      { cityId: "seoul", lodgingPerPersonPerNight: est(80), dailySpendPerPerson: est(60) },
      { cityId: "beijing", lodgingPerPersonPerNight: est(65), dailySpendPerPerson: est(45) },
      { cityId: "hongkong", lodgingPerPersonPerNight: est(120), dailySpendPerPerson: est(85) },
      { cityId: "taipei", lodgingPerPersonPerNight: est(70), dailySpendPerPerson: est(50) },
    ],
    fixedEvents: [
      {
        id: "hk-concert",
        cityId: "hongkong",
        startDate: "2027-04-20",
        endDate: "2027-04-20",
        label: "Concert in Hong Kong",
      },
    ],
    preferences: [],
    accepted: ["tokyo", "seoul", "beijing", "hongkong", "taipei"],
  };
}

describe("Phase 1 Engine v1: Three-zone Preference Board (Formula B)", () => {
  it("interpolates multi-card zones linearly and handles lone cards at +2.0, 0.0, -2.0", () => {
    const multi: PreferenceBoard = {
      travelerId: "t1",
      loveIt: ["tokyo", "seoul", "beijing"],
      sure: ["chongqing", "shenzhen", "taipei"],
      pass: ["osaka", "kyoto", "busan"],
    };
    const m = scorePreferenceBoard(multi);
    expect(m["tokyo"]).toEqual({ weight: 2.0, skip: false });
    expect(m["seoul"]).toEqual({ weight: 1.5, skip: false });
    expect(m["beijing"]).toEqual({ weight: 1.0, skip: false });
    expect(m["chongqing"]).toEqual({ weight: 0.5, skip: false });
    expect(m["shenzhen"]).toEqual({ weight: 0.0, skip: false });
    expect(m["taipei"]).toEqual({ weight: -0.5, skip: false });
    expect(m["osaka"]).toEqual({ weight: -1.0, skip: true });
    expect(m["kyoto"]).toEqual({ weight: -1.5, skip: true });
    expect(m["busan"]).toEqual({ weight: -2.0, skip: true });

    const single: PreferenceBoard = {
      travelerId: "t2",
      loveIt: ["tokyo"],
      sure: ["seoul"],
      pass: ["osaka"],
    };
    const s = scorePreferenceBoard(single);
    expect(s["tokyo"]).toEqual({ weight: 2.0, skip: false });
    expect(s["seoul"]).toEqual({ weight: 0.0, skip: false });
    expect(s["osaka"]).toEqual({ weight: -2.0, skip: true });
  });

  it("excludes pinned mustInclude and fixedEvents cities from band interpolation", () => {
    const board: PreferenceBoard = {
      travelerId: "t1",
      loveIt: ["hongkong", "tokyo", "seoul"],
      sure: ["beijing"],
      pass: [],
    };
    const scores = scorePreferenceBoard(board, ["hongkong"]);
    expect(scores["hongkong"]).toBeUndefined();
    expect(scores["tokyo"]).toEqual({ weight: 2.0, skip: false });
    expect(scores["seoul"]).toEqual({ weight: 1.0, skip: false });
    expect(scores["beijing"]).toEqual({ weight: 0.0, skip: false });
  });

  it("applies Formula B weights and -10 skip penalty during route generation", () => {
    const input: TripInput = {
      currency: CAD,
      startDate: "2027-06-01",
      endDate: "2027-06-05",
      cities: [
        { id: "A", name: "Alpha", minNights: 2, maxNights: 2 },
        { id: "B", name: "Bravo", minNights: 2, maxNights: 2 },
        { id: "C", name: "Charlie", minNights: 2, maxNights: 2 },
      ],
      travelers: [{ id: "T1", name: "T1", home: "H" }],
      legs: [
        leg("H", "A", 300, 300),
        leg("A", "H", 300, 300),
        leg("H", "B", 300, 300),
        leg("B", "H", 300, 300),
        leg("A", "B", 60, 50),
        leg("A", "C", 60, 50),
        leg("C", "H", 300, 300),
      ],
      cityCosts: [
        { cityId: "A", lodgingPerPersonPerNight: quote(50), dailySpendPerPerson: quote(30) },
        { cityId: "B", lodgingPerPersonPerNight: quote(50), dailySpendPerPerson: quote(30) },
        { cityId: "C", lodgingPerPersonPerNight: quote(50), dailySpendPerPerson: quote(30) },
      ],
      fixedEvents: [],
      preferences: [],
      preferenceBoards: [
        {
          travelerId: "T1",
          loveIt: ["B"], // lone loveIt = +2.0
          sure: [], // unplaced = 0.0
          pass: ["C"], // -2.0 + -10 skip penalty
        },
      ],
      mustInclude: ["A"],
    };

    const r = generateRouteOptions(input);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const mostWanted = r.alternatives.find((a) => a.labels.includes("most_wanted"))!;
    expect(mostWanted.route.metrics.citiesIncluded).toEqual(["A", "B"]);
    // A is pinned (0.0), B is top of loveIt (+2.0 * 2 nights = 4.0).
    expect(mostWanted.route.metrics.satisfaction).toBe(4);
  });
});

describe("Phase 1 Engine v1: Variable-length city cuts & date sliding", () => {
  it("slides pre-event departure later when cutting an early city before a fixed event", () => {
    const base = asiaAprilTrip();
    const sim = simulateChange(base, { type: "remove", cityId: "seoul" });
    expect(sim.ok).toBe(true);
    if (!sim.ok) return;

    const cheapest = sim.outcomes.find((o) => o.objective === "cheapest")!;
    expect(cheapest.baseline).not.toBeNull();
    expect(cheapest.proposed).not.toBeNull();

    const b = cheapest.baseline!;
    const p = cheapest.proposed!;
    // Proposed drops Seoul (3 nights) -> 3 nights shorter, startDate slides later, HK stays on 2027-04-20.
    expect(p.totalNights).toBeLessThan(b.totalNights);
    expect(p.startDate > b.startDate).toBe(true);
    expect(p.metrics.startDate).toBe(p.startDate);
    expect(p.metrics.endDate).toBe(p.endDate);
    expect(p.metrics.totalNights).toBe(p.totalNights);

    const hk = p.stops.find((s) => s.cityId === "hongkong")!;
    expect(hk.checkIn <= "2027-04-20" && "2027-04-20" < hk.checkOut).toBe(true);
  });

  it("pulls return date earlier when cutting a post-event city", () => {
    const base = asiaAprilTrip();
    const sim = simulateChange(base, { type: "remove", cityId: "taipei" });
    expect(sim.ok).toBe(true);
    if (!sim.ok) return;

    const cheapest = sim.outcomes.find((o) => o.objective === "cheapest")!;
    const b = cheapest.baseline!;
    const p = cheapest.proposed!;
    expect(p.totalNights).toBe(b.totalNights - 2);
    expect(p.endDate < b.endDate).toBe(true);
    expect(p.startDate).toBe(b.startDate);

    const hk = p.stops.find((s) => s.cityId === "hongkong")!;
    expect(hk.checkIn <= "2027-04-20" && "2027-04-20" < hk.checkOut).toBe(true);
  });

  it("pulls end date earlier on a no-event trip while keeping startDate intact", () => {
    const noEvent: TripInput = {
      ...asiaAprilTrip(),
      fixedEvents: [],
      startDate: "2027-04-06",
      endDate: "2027-04-21", // 15 nights
    };
    const sim = simulateChange(noEvent, { type: "remove", cityId: "seoul" });
    expect(sim.ok).toBe(true);
    if (!sim.ok) return;
    const cheapest = sim.outcomes.find((o) => o.objective === "cheapest")!;
    const b = cheapest.baseline!;
    const p = cheapest.proposed!;
    expect(p.startDate).toBe("2027-04-06");
    expect(p.totalNights).toBe(b.totalNights - 3);
    expect(p.endDate < b.endDate).toBe(true);
  });

  it("redistributes nights between two fixed events or fails with no_valid_allocation when maxNights blocks it", () => {
    const twoEvents = (bMaxNights: number): TripInput => ({
      currency: CAD,
      startDate: "2027-05-01",
      endDate: "2027-05-11", // 10 nights: 0..9
      cities: [
        { id: "A", name: "A", minNights: 1, maxNights: 1 },
        { id: "B", name: "B", minNights: 2, maxNights: bMaxNights },
        { id: "C", name: "C", minNights: 2, maxNights: 4 },
        { id: "D", name: "D", minNights: 1, maxNights: 1 },
      ],
      travelers: [{ id: "T", name: "T", home: "H" }],
      legs: [
        leg("H", "A", 60, 100),
        leg("A", "B", 60, 100),
        leg("B", "C", 60, 100),
        leg("C", "D", 60, 100),
        leg("B", "D", 60, 100),
        leg("D", "H", 60, 100),
      ],
      cityCosts: ["A", "B", "C", "D"].map((cityId) => ({
        cityId,
        lodgingPerPersonPerNight: est(50),
        dailySpendPerPerson: est(30),
      })),
      fixedEvents: [
        { id: "e1", cityId: "A", startDate: "2027-05-01", endDate: "2027-05-01", label: "Start" },
        { id: "e2", cityId: "D", startDate: "2027-05-10", endDate: "2027-05-10", label: "End" },
      ],
      preferences: [],
      accepted: ["A", "B", "C", "D"],
    });

    // When B has maxNights=8, cutting C redistributes all 8 inter-event nights to B.
    const okSim = simulateChange(twoEvents(8), { type: "remove", cityId: "C" });
    expect(okSim.ok).toBe(true);
    if (okSim.ok) {
      const p = okSim.outcomes[0]!.proposed!;
      expect(p.stops.find((s) => s.cityId === "B")?.nights).toBe(8);
      expect(p.totalNights).toBe(10);
    }

    // When B has maxNights=5, cutting C makes the 8-night gap impossible -> no_valid_allocation.
    const failSim = simulateChange(twoEvents(5), { type: "remove", cityId: "C" });
    expect(failSim.ok).toBe(true);
    if (failSim.ok) {
      expect(failSim.proposedFeasibleCount).toBe(0);
    }
    const directFail = generateRouteOptions({
      ...twoEvents(5),
      cities: twoEvents(5).cities.filter((c) => c.id !== "C"),
      legs: twoEvents(5).legs.filter((l) => l.from !== "C" && l.to !== "C"),
      cityCosts: twoEvents(5).cityCosts.filter((c) => c.cityId !== "C"),
      accepted: ["A", "B", "D"],
    });
    expect(directFail.ok).toBe(false);
    if (!directFail.ok) {
      expect(directFail.errors[0]?.rejections?.no_valid_allocation).toBeGreaterThan(0);
    }
  });
});

describe("Phase 1 Engine v1: Lodging & daily spend estimate deltas", () => {
  it("reduces lodging and daily totals by 3 nights when dropping a 3-night city and tags estimate", () => {
    const base = asiaAprilTrip();
    const sim = simulateChange(base, { type: "remove", cityId: "seoul" });
    expect(sim.ok).toBe(true);
    if (!sim.ok) return;

    const cheapest = sim.outcomes.find((o) => o.objective === "cheapest")!;
    const delta = cheapest.comparison!.travelerDeltas[0]!.delta;
    // Seoul: lodging $80/night, daily $60/night -> its 3-night minimum stay is at least -$240
    // lodging, -$180 daily. Spare nights are now spread across cities by weight, so the other
    // stops can shift by a night and move the delta a little further.
    expect(delta.lodging.amountMinor).toBeLessThanOrEqual(-3 * 8_000);
    expect(delta.daily.amountMinor).toBeLessThanOrEqual(-3 * 6_000);
    expect(cheapest.proposed!.metrics.priceSources).toContain("estimate");
  });
});

describe("Phase 1 Engine v1: Soft budgets & privacy redaction", () => {
  it("keeps over-budget routes, attaches headroom & isOverBudget, and suppresses count for < 3 travelers", () => {
    const sentinel = 987654321;
    const base = asiaAprilTrip();
    const withSentinel: TripInput = {
      ...base,
      travelers: [
        { id: "alex", name: "Alex", home: "YYZ", budgetCeiling: money(sentinel, CAD) },
        { id: "bea", name: "Bea", home: "YYZ", budgetCeiling: money(100_000, CAD) }, // definitely over budget
        { id: "chen", name: "Chen", home: "YYZ", budgetCeiling: money(100_000, CAD) }, // definitely over budget
      ],
    };

    const r = generateRouteOptions(withSentinel);
    expect(r.ok).toBe(true);
    if (!r.ok) return;

    const route = r.alternatives[0]!.route;
    expect(route.metrics.overBudgetCount).toBe(2);
    const beaCost = route.travelerCosts.find((c) => c.travelerId === "bea")!;
    expect(beaCost.isOverBudget).toBe(true);
    expect(beaCost.headroom!.amountMinor).toBeLessThan(0);

    // Redact for bea: Alex's sentinel ceiling/headroom and isOverBudget must not appear anywhere.
    const redactedOpts = redactOptionsForViewer(r, "bea");
    expect(redactedOpts.ok).toBe(true);
    if (!redactedOpts.ok) return;
    expect(JSON.stringify(redactedOpts)).not.toContain(String(sentinel - beaCost.total.amountMinor));
    for (const alt of redactedOpts.alternatives) {
      const alex = alt.route.travelerCosts.find((c) => c.travelerId === "alex")!;
      expect(alex).not.toHaveProperty("headroom");
      expect(alex).not.toHaveProperty("isOverBudget");
      const bea = alt.route.travelerCosts.find((c) => c.travelerId === "bea")!;
      expect(bea).toHaveProperty("headroom");
      expect(bea.isOverBudget).toBe(true);
    }

    // Also verify redactSimulationForViewer strips sentinel from baseline & proposed.
    const sim = simulateChange(withSentinel, { type: "remove", cityId: "seoul" });
    expect(sim.ok).toBe(true);
    if (sim.ok) {
      const redactedSim = redactSimulationForViewer(sim, "bea");
      expect(redactedSim.ok).toBe(true);
      if (!redactedSim.ok) return;
      for (const o of redactedSim.outcomes) {
        for (const plan of [o.baseline, o.proposed]) {
          if (!plan) continue;
          const alex = plan.travelerCosts.find((c) => c.travelerId === "alex")!;
          expect(alex).not.toHaveProperty("headroom");
          expect(alex).not.toHaveProperty("isOverBudget");
        }
      }
    }

    // 2-person trip: overBudgetCount must be suppressed/omitted.
    const twoPerson: TripInput = {
      ...withSentinel,
      travelers: withSentinel.travelers.slice(0, 2),
    };
    const r2 = generateRouteOptions(twoPerson);
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      const redacted2 = redactForViewer(r2.alternatives[0]!.route, "alex");
      expect(redacted2.metrics.overBudgetCount).toBeUndefined();
    }
  });
});
