import { describe, expect, it } from "vitest";
import type { LiveQuoteSample } from "@/server/pricing-store";
import { renderSpotCheck } from "./spot-check";

const sample = (over: Partial<LiveQuoteSample> = {}): LiveQuoteSample => ({
  id: "q1",
  tripId: "t1",
  kind: "leg",
  originAirport: "NRT",
  destinationAirport: "ICN",
  amountMinor: 21050,
  currency: "CAD",
  provider: "serpapi_google_flights",
  fetchedAt: "2026-12-11T10:00:00.000Z",
  sourceUrl: "https://www.google.com/travel/flights?q=x",
  ...over,
});

describe("renderSpotCheck", () => {
  it("lists each stored live quote with its price, airports, time and a link to check by hand", () => {
    const text = renderSpotCheck([sample()]);
    expect(text).toContain("NRT to ICN");
    expect(text).toContain("$210.50");
    expect(text).toContain("2026-12-11T10:00:00.000Z");
    expect(text).toContain("https://www.google.com/travel/flights?q=x");
  });

  it("says plainly when a quote has no stored link, and when there is nothing to check", () => {
    expect(renderSpotCheck([sample({ sourceUrl: null })])).toContain("no link stored");
    expect(renderSpotCheck([])).toMatch(/no live quotes/i);
  });

  it("describes a long-haul fare differently from a leg", () => {
    expect(renderSpotCheck([sample({ kind: "long_haul_fare" })])).toContain("round-trip fare");
  });
});
