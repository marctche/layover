import { describe, expect, it } from "vitest";
import { tradeoffText, type LiveRoute } from "./live-routes";

const route = (n: number, priceMinor: number, travelMinutes: number) => ({ n, priceMinor, travelMinutes }) as LiveRoute;

describe("tradeoffText", () => {
  it("states the cost and travel difference against the top route", () => {
    expect(tradeoffText(route(2, 150000, 600), route(1, 120000, 840), "CAD")).toBe("Compared with Route 1: $300 more per person, 4 h less in transit.");
  });
  it("is null when the two match", () => {
    expect(tradeoffText(route(2, 100, 60), route(1, 100, 60), "CAD")).toBeNull();
  });
});
