import { describe, expect, it } from "vitest";
import { generateRouteOptions } from "@/domain";
import { asiaDemo } from "./fixtures/asia-demo";

function run() {
  const r = generateRouteOptions(asiaDemo);
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.errors)}`);
  return r;
}

describe("Asia demo fixture", () => {
  it("returns at least two alternatives", () => {
    expect(run().alternatives.length).toBeGreaterThanOrEqual(2);
  });

  it("puts the group in Hong Kong on the night of 2027-06-12 in every alternative", () => {
    for (const { route } of run().alternatives) {
      const hk = route.stops.find((s) => s.cityId === "hongkong");
      expect(hk, route.id).toBeDefined();
      expect(hk!.checkIn <= "2027-06-12" && "2027-06-12" < hk!.checkOut, route.id).toBe(true);
    }
  });

  it("computes signed headroom and overBudgetCount for every traveler", () => {
    for (const { route } of run().alternatives) {
      let overCount = 0;
      for (const t of asiaDemo.travelers) {
        const cost = route.travelerCosts.find((c) => c.travelerId === t.id)!;
        const expectedHeadroom = t.budgetCeiling!.amountMinor - cost.total.amountMinor;
        expect(cost.headroom?.amountMinor).toBe(expectedHeadroom);
        expect(cost.isOverBudget).toBe(expectedHeadroom < 0);
        if (expectedHeadroom < 0) overCount += 1;
      }
      expect(route.metrics.overBudgetCount).toBe(overCount);
    }
  });

  it("stays within the 14-night outer window and only uses synthetic prices", () => {
    for (const { route } of run().alternatives) {
      const sumNights = route.stops.reduce((n, s) => n + s.nights, 0);
      expect(sumNights).toBeLessThanOrEqual(14);
      expect(route.totalNights).toBe(sumNights);
      expect(route.metrics.totalNights).toBe(sumNights);
      expect(route.startDate >= asiaDemo.startDate).toBe(true);
      expect(route.endDate <= asiaDemo.endDate).toBe(true);
      expect(route.metrics.priceSources).toEqual(["synthetic"]);
    }
  });

  it("never routes through a missing leg", () => {
    for (const { route } of run().alternatives) {
      for (const l of route.intercityLegs) expect(`${l.from}>${l.to}`).not.toMatch(/tokyo>(chongqing|shenzhen)|(chongqing|shenzhen)>tokyo/);
    }
  });

  it("is deterministic", () => {
    expect(run()).toEqual(run());
  });
});
