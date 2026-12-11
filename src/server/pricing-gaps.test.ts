import { describe, expect, it } from "vitest";
import { describeRunGaps, flightGapText, parseFlightGap, parseRunGaps } from "./pricing-gaps";

const names: Record<string, string> = { a: "Stavanger", b: "Stockholm", c: "Reykjavik" };
const nameOf = (id: string) => names[id] ?? id;

describe("parseRunGaps", () => {
  it("says nothing while a run is still going or when there is none", () => {
    expect(parseRunGaps(null)).toBeNull();
    expect(parseRunGaps({ status: "running", progress: {} })).toBeNull();
  });

  it("reads missing daily spend, lodging and flights from a partial run", () => {
    const gaps = parseRunGaps({
      status: "partial",
      progress: {
        cities: { a: { lodging: "priced", dailySpend: "missing" }, b: { lodging: "missing", dailySpend: "missing" } },
        flights: { priced: 6, missing: 6, notRun: 0 },
        missing: [{ id: "oj:a>c", kind: "flights", reason: "no_results" }, { id: "ow:b>c", kind: "flights", reason: "held" }],
      },
    })!;
    expect(gaps.dailySpendMissing).toEqual(["a", "b"]);
    expect(gaps.lodgingMissing).toEqual(["b"]);
    expect(describeRunGaps(gaps, nameOf, { dailySpend: ["a", "b"], lodging: [] })).toEqual([
      "Daily spend could not be estimated for Stavanger and Stockholm.",
      "6 of 12 flight searches returned no price.",
    ]);
    expect(gaps.flightGaps.map((g) => flightGapText(g, nameOf))).toEqual(["Flight in to Stavanger, home from Reykjavik", "Flight Stockholm to Reykjavik"]);
  });

  it("leaves out a city a price has since been stored for", () => {
    const gaps = parseRunGaps({ status: "partial", progress: { cities: { a: { dailySpend: "missing" } } } })!;
    expect(describeRunGaps(gaps, nameOf, { dailySpend: [], lodging: [] })).toEqual([]);
  });

  it("does not guess at an unrecognised id", () => {
    expect(flightGapText(parseFlightGap("plan", "plan_rejected"), nameOf)).toBeNull();
  });
});
