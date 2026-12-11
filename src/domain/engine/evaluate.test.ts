import { describe, expect, it } from "vitest";
import { leg, quote } from "../../../tests/helpers/builders";
import { money } from "../money/money";
import type { Leg, TripInput } from "../trip/types";
import { diffRoutes } from "./diff";
import { evaluateRoute, type EvaluateError, type StopSpec } from "./evaluate";
import { generateRouteOptions } from "./generate";
import { applyLabEdits } from "./lab-edits";
import { redactForViewer } from "./redact";
import type { RoutePlan } from "./types";

// Trip Apr 6 to Apr 24 (18 nights), concert in Hong Kong on Apr 20.
// Every priced leg is 100.00 and 120 minutes except Beijing to Hong Kong (9 hours).
// Home legs are 500.00 each way. Lodging is 100.00 a night, daily spend is zero.
const CITIES = [
  { id: "tokyo", name: "Tokyo", minNights: 2 },
  { id: "seoul", name: "Seoul", minNights: 2, maxNights: 6, lat: 37.57, lng: 126.98 },
  { id: "beijing", name: "Beijing", minNights: 2 },
  { id: "hk", name: "Hong Kong", minNights: 1, lat: 22.32, lng: 114.17 },
  { id: "chongqing", name: "Chongqing", minNights: 2, lat: 29.56, lng: 106.55 },
];
const PRICED = ["tokyo", "seoul", "beijing", "hk"];

function trip(over: Partial<TripInput> = {}): TripInput {
  const legs: Leg[] = [];
  for (const a of PRICED) for (const b of PRICED) if (a !== b) legs.push(leg(a, b, a === "beijing" && b === "hk" ? 540 : 120, 100));
  for (const c of CITIES) legs.push(leg("home", c.id, 600, 500), leg(c.id, "home", 600, 500));
  return {
    currency: "CAD",
    startDate: "2027-04-06",
    endDate: "2027-04-24",
    cities: CITIES,
    travelers: [
      { id: "me", name: "Me", home: "home", budgetCeiling: money(300_000, "CAD") },
      { id: "you", name: "You", home: "home" },
    ],
    legs,
    cityCosts: CITIES.map((c) => ({ cityId: c.id, lodgingPerPersonPerNight: quote(100), dailySpendPerPerson: quote(0) })),
    fixedEvents: [{ id: "e", cityId: "hk", startDate: "2027-04-20", endDate: "2027-04-20", label: "the concert" }],
    preferences: [],
    ...over,
  };
}

const BASE: StopSpec[] = [
  { cityId: "tokyo", nights: 5 },
  { cityId: "seoul", nights: 4 },
  { cityId: "beijing", nights: 5 },
  { cityId: "hk", nights: 4 },
];

function ok(input: TripInput, stops: StopSpec[], baseline?: RoutePlan): RoutePlan {
  const r = evaluateRoute(input, stops, baseline);
  if (!r.ok) throw new Error(`expected ok: ${JSON.stringify(r.errors)}`);
  return r.route;
}
function errors(input: TripInput, stops: StopSpec[], baseline?: RoutePlan): EvaluateError[] {
  const r = evaluateRoute(input, stops, baseline);
  if (r.ok) throw new Error("expected rejection");
  return r.errors;
}

describe("evaluateRoute dates", () => {
  const baseline = ok(trip(), BASE);

  it("prices and dates a full route with the event stop pinned to its date", () => {
    expect(baseline.stops.map((s) => [s.cityId, s.checkIn, s.checkOut])).toEqual([
      ["tokyo", "2027-04-06", "2027-04-11"],
      ["seoul", "2027-04-11", "2027-04-15"],
      ["beijing", "2027-04-15", "2027-04-20"],
      ["hk", "2027-04-20", "2027-04-24"],
    ]);
    // 500 out + 500 back + three legs of 100 + 18 nights at 100.
    expect(baseline.travelerCosts[0]!.total.amountMinor).toBe(310_000);
    // Three legs (120, 120, 540) plus the mean of each traveler's flights out and home (600 + 600).
    expect(baseline.metrics.totalTravelMinutes).toBe(120 + 120 + 540 + 600 + 600);
    expect(baseline.metrics.estimatedLegs).toEqual([]);
  });

  it("matches the engine's own route when given that route as baseline", () => {
    const engine = generateRouteOptions({ ...trip(), accepted: ["tokyo", "seoul", "beijing"], mustInclude: [], maxAlternatives: 50 });
    if (!engine.ok) throw new Error("expected ok");
    for (const alt of engine.alternatives) {
      const again = ok(trip({ accepted: ["tokyo", "seoul", "beijing"] }), alt.route.stops.map((s) => ({ cityId: s.cityId, nights: s.nights })), alt.route);
      expect(again.stops).toEqual(alt.route.stops);
      expect(again.metrics.groupTotal).toEqual(alt.route.metrics.groupTotal);
      expect(again.startDate).toBe(alt.route.startDate);
    }
  });

  it("cutting a city moves the start later and keeps the event date", () => {
    const cut = ok(trip(), BASE.filter((s) => s.cityId !== "beijing"), baseline);
    expect(cut.startDate).toBe("2027-04-11");
    expect(cut.endDate).toBe("2027-04-24");
    expect(cut.stops.at(-1)).toMatchObject({ cityId: "hk", checkIn: "2027-04-20" });
    expect(cut.totalNights).toBe(13);
    // Freed nights are not handed to anyone: Tokyo and Seoul keep their nights.
    expect(cut.stops.map((s) => s.nights)).toEqual([5, 4, 4]);
  });

  it("trimming a stop moves the start later by the trimmed nights", () => {
    const trimmed = ok(trip(), BASE.map((s) => (s.cityId === "seoul" ? { ...s, nights: 3 } : s)), baseline);
    expect(trimmed.startDate).toBe("2027-04-07");
  });

  it("trimming the event city keeps its arrival while that still covers the event", () => {
    const trimmed = ok(trip(), BASE.map((s) => (s.cityId === "hk" ? { ...s, nights: 2 } : s)), baseline);
    expect(trimmed.stops.at(-1)).toMatchObject({ checkIn: "2027-04-20", checkOut: "2027-04-22" });
    expect(trimmed.endDate).toBe("2027-04-22");
  });

  it("reordering cities that sit before the event keeps the same dates", () => {
    const swapped = ok(trip(), [BASE[1]!, BASE[0]!, BASE[2]!, BASE[3]!], baseline);
    expect(swapped.startDate).toBe("2027-04-06");
    expect(swapped.stops.map((s) => s.cityId)).toEqual(["seoul", "tokyo", "beijing", "hk"]);
  });

  it("rejects an add that would start before the trip, naming the pinned event", () => {
    const e = errors(trip(), [{ cityId: "chongqing", nights: 2 }, ...BASE], baseline);
    expect(e[0]).toMatchObject({
      code: "starts_before_trip",
      message: "Hong Kong stays on Apr 20 for the concert, so this would start the trip Apr 4, before Apr 6.",
    });
  });

  it("rejects moving the event city earlier when the rest would run past the trip end", () => {
    const e = errors(trip(), [BASE[3]!, BASE[0]!, BASE[1]!, BASE[2]!], baseline);
    expect(e[0]!.code).toBe("ends_after_trip");
    expect(e[0]!.message).toContain("Hong Kong stays on Apr 20 for the concert");
    expect(e[0]!.message).toContain("after Apr 24");
  });

  it("fits a remove plus an add when the cut is applied first", () => {
    const applied = applyLabEdits(trip(), BASE, [
      { type: "add", cityId: "chongqing", nights: 2, index: 2 },
      { type: "remove", cityId: "beijing" },
    ]);
    if (!applied.ok) throw new Error("expected ok");
    expect(applied.stops.map((s) => s.cityId)).toEqual(["tokyo", "seoul", "chongqing", "hk"]);
    const route = ok(trip(), applied.stops, baseline);
    expect(route.startDate).toBe("2027-04-09");
  });

  it("rejects an event stop too short to cover a multi-day event", () => {
    const long = trip({ fixedEvents: [{ id: "e", cityId: "hk", startDate: "2027-04-20", endDate: "2027-04-21", label: "the festival" }] });
    const e = errors(long, BASE.map((s) => (s.cityId === "hk" ? { ...s, nights: 1 } : s)));
    expect(e[0]).toMatchObject({ code: "event_not_covered", message: "Hong Kong needs at least 2 nights to cover the festival." });
  });

  it("anchors a route with no fixed event to the baseline end, or the trip end without one", () => {
    const free = trip({ fixedEvents: [] });
    const first = ok(free, [{ cityId: "tokyo", nights: 4 }, { cityId: "seoul", nights: 4 }], undefined);
    expect([first.startDate, first.endDate]).toEqual(["2027-04-16", "2027-04-24"]);
    const early = ok(free, [{ cityId: "tokyo", nights: 4 }, { cityId: "seoul", nights: 4 }]);
    const cutFromEarly = ok(free, [{ cityId: "seoul", nights: 4 }], { ...early, endDate: "2027-04-20" });
    expect([cutFromEarly.startDate, cutFromEarly.endDate]).toEqual(["2027-04-16", "2027-04-20"]);
  });
});

describe("evaluateRoute rules", () => {
  it("rejects nights below the minimum or above the maximum", () => {
    expect(errors(trip(), BASE.map((s) => (s.cityId === "tokyo" ? { ...s, nights: 1 } : s)))[0]).toMatchObject({
      code: "below_min_nights",
      message: "Tokyo needs at least 2 nights.",
    });
    expect(errors(trip(), BASE.map((s) => (s.cityId === "seoul" ? { ...s, nights: 7 } : s)))[0]).toMatchObject({
      code: "above_max_nights",
      message: "Seoul allows at most 6 nights.",
    });
  });

  it("rejects dropping a fixed-event or must-visit city, and breaking a locked order", () => {
    expect(errors(trip(), BASE.slice(0, 3))[0]).toMatchObject({ code: "required_city_missing", cityId: "hk" });
    expect(errors(trip({ mustInclude: ["tokyo"] }), BASE.slice(1))[0]).toMatchObject({ code: "required_city_missing", cityId: "tokyo" });
    expect(errors(trip({ lockedOrder: ["tokyo", "seoul"] }), [BASE[1]!, BASE[0]!, BASE[2]!, BASE[3]!])[0]!.code).toBe("order_locked");
    expect(errors(trip({ startCity: "tokyo" }), [BASE[1]!, BASE[0]!, BASE[2]!, BASE[3]!])[0]!.code).toBe("order_locked");
    expect(errors(trip({ endCity: "hk" }), [BASE[3]!, BASE[0]!])[0]!.code).toBe("order_locked");
  });

  it("allows dropping an accepted city: that is the group's choice, not a rule", () => {
    const route = ok(trip({ accepted: ["tokyo", "seoul", "beijing"] }), BASE.slice(1));
    expect(route.stops).toHaveLength(3);
  });

  it("rejects unknown and repeated cities and an empty route", () => {
    expect(errors(trip(), [{ cityId: "paris", nights: 2 }])[0]!.code).toBe("unknown_city");
    expect(errors(trip(), [BASE[0]!, BASE[0]!])[0]!.code).toBe("duplicate_city");
    expect(errors(trip(), [])[0]!.code).toBe("empty_route");
  });

  it("labels an unquoted leg as an estimate and never as a price", () => {
    const route = ok(trip({ fixedEvents: [] }), [{ cityId: "seoul", nights: 3 }, { cityId: "chongqing", nights: 3 }]);
    expect(route.metrics.estimatedLegs).toEqual([{ from: "seoul", to: "chongqing" }]);
    expect(route.intercityLegs[0]!.pricePerPerson.source).toBe("estimate");
    expect(route.metrics.priceSources).toContain("estimate");
  });

  it("rejects a pair confirmed unavailable and a pair with nothing to estimate from", () => {
    const blocked = trip({ fixedEvents: [], unavailablePairs: [{ from: "tokyo", to: "chongqing" }] });
    expect(errors(blocked, [{ cityId: "tokyo", nights: 3 }, { cityId: "chongqing", nights: 3 }])[0]).toMatchObject({
      code: "leg_unavailable",
      message: "There is no service from Tokyo to Chongqing.",
    });
    expect(errors(trip({ fixedEvents: [] }), [{ cityId: "tokyo", nights: 3 }, { cityId: "chongqing", nights: 3 }])[0]!.code).toBe("leg_unpriced");
  });

  it("flags a leg over eight hours as a long travel day without rejecting it", () => {
    const route = ok(trip(), BASE);
    expect(route.legFlags).toEqual([{ from: "beijing", to: "hk", flag: "long_travel_day" }]);
  });

  it("rejects a route when no flight home is priced", () => {
    const input = trip({ legs: trip().legs.filter((l) => !(l.from === "home" && l.to === "tokyo")) });
    expect(errors(input, BASE)[0]!.code).toBe("missing_home_leg");
  });
});

describe("diffRoutes", () => {
  const input = trip();
  const baseline = ok(input, BASE);

  it("reports the viewer's cost, time, nights, order and headroom for a cut", () => {
    const proposed = ok(input, BASE.filter((s) => s.cityId !== "beijing"), baseline);
    const d = diffRoutes(baseline, proposed, "me");
    // Beijing out: 5 nights of lodging and one leg less.
    expect(d.viewerCost?.total.amountMinor).toBe(-(5 * 10_000) - 10_000);
    expect(d.viewerCost?.lodging.amountMinor).toBe(-50_000);
    expect(d.nightsDelta).toBe(-5);
    expect(d.citiesRemoved).toEqual(["beijing"]);
    expect(d.order.changed).toBe(false);
    expect(d.startDate).toEqual({ from: "2027-04-06", to: "2027-04-11" });
    expect(d.travelMinutesDelta).toBe(proposed.metrics.totalTravelMinutes - baseline.metrics.totalTravelMinutes);
    expect(d.nightsByCity.find((n) => n.cityId === "beijing")).toEqual({ cityId: "beijing", from: 5, to: 0, delta: -5 });
    expect(d.viewerBudget?.headroomBefore.amountMinor).toBe(300_000 - 310_000);
    expect(d.viewerBudget?.overBefore).toBe(true);
    expect(d.viewerBudget?.headroomAfter.amountMinor).toBe(300_000 - 250_000);
    expect(d.viewerBudget?.overAfter).toBe(false);
  });

  it("detects a reorder among shared cities and exposes nothing about another traveler", () => {
    const proposed = ok(input, [BASE[1]!, BASE[0]!, BASE[2]!, BASE[3]!], baseline);
    const d = diffRoutes(baseline, proposed, "you");
    expect(d.order.changed).toBe(true);
    expect(d.viewerBudget).toBeNull();
    expect(JSON.stringify(d)).not.toContain("me");
    expect(JSON.stringify(d)).not.toContain("300000");
  });

  it("is safe on routes that already went through redaction", () => {
    const proposed = ok(input, BASE.filter((s) => s.cityId !== "beijing"), baseline);
    const d = diffRoutes(redactForViewer(baseline, "you"), redactForViewer(proposed, "you"), "me");
    expect(d.viewerBudget).toBeNull();
  });
});

describe("applyLabEdits", () => {
  const input = trip();
  it("reports edits that name cities not in the route", () => {
    const r = applyLabEdits(input, BASE, [{ type: "remove", cityId: "chongqing" }]);
    expect(r.ok).toBe(false);
    const add = applyLabEdits(input, BASE, [{ type: "add", cityId: "tokyo" }]);
    expect(add.ok).toBe(false);
  });

  it("swaps, moves and defaults an added city to its minimum nights before a fixed final city", () => {
    const swapped = applyLabEdits(input, BASE, [{ type: "swap", cityId: "tokyo", withCityId: "seoul" }]);
    expect(swapped.ok && swapped.stops.map((s) => s.cityId)).toEqual(["seoul", "tokyo", "beijing", "hk"]);
    const moved = applyLabEdits(input, BASE, [{ type: "move", cityId: "beijing", toIndex: 0 }]);
    expect(moved.ok && moved.stops.map((s) => s.cityId)).toEqual(["beijing", "tokyo", "seoul", "hk"]);
    const added = applyLabEdits({ ...input, endCity: "hk" }, BASE, [{ type: "add", cityId: "chongqing" }]);
    expect(added.ok && added.stops.map((s) => [s.cityId, s.nights])).toEqual([["tokyo", 5], ["seoul", 4], ["beijing", 5], ["chongqing", 2], ["hk", 4]]);
  });

  it("runs trims before extensions in one batch", () => {
    const r = applyLabEdits(input, BASE, [
      { type: "nights", cityId: "tokyo", nights: 6 },
      { type: "nights", cityId: "seoul", nights: 2 },
    ]);
    expect(r.ok && r.stops.map((s) => s.nights)).toEqual([6, 2, 5, 4]);
  });
});
