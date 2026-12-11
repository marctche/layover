import { describe, expect, it } from "vitest";
import { describeRunGaps, limitNote, flightGapText, parseFlightGap, parseRunGaps } from "./pricing-gaps";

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

  it("says a cap stopped the run, not that nothing was found", () => {
    const progress = {
      capReached: "daily",
      cities: { a: { lodging: "not_run", dailySpend: "not_run", notes: ["search cap reached before this city's hotels"] } },
      flights: { priced: 0, missing: 0, notRun: 17 },
      notRun: [{ id: "ow:a>b", kind: "one_way", reason: "search limit 200 reached" }],
      missing: [],
    };
    const gaps = parseRunGaps({ status: "failed", progress })!;
    const lines = describeRunGaps(gaps, nameOf, { dailySpend: [], lodging: [] });
    expect(lines).toEqual(["Daily search limit reached. Prices resume after it resets at midnight UTC."]);
    expect(lines.join(" ")).not.toMatch(/no price|could not/);
    expect(describeRunGaps(parseRunGaps({ status: "partial", progress: { ...progress, capReached: "trip" } })!, nameOf, { dailySpend: [], lodging: [] })).toEqual([
      "Search limit for this trip reached. Some prices were not looked up.",
    ]);
    expect(describeRunGaps(parseRunGaps({ status: "partial", progress: { ...progress, capReached: undefined } })!, nameOf, { dailySpend: [], lodging: [] })).toEqual([
      "Search limit reached. Some prices were not looked up.",
    ]);
  });

  it("keeps cap, no result and timed out apart in one run", () => {
    const gaps = parseRunGaps({
      status: "partial",
      progress: {
        capReached: "trip",
        cities: {
          a: { lodging: "missing", dailySpend: "priced", notes: ["lodging: timed out after 10 s"] },
          b: { lodging: "missing", dailySpend: "missing", notes: ["lodging: no_results", "daily spend: timed out after 60 s"] },
          c: { lodging: "not_run", dailySpend: "not_run", notes: [] },
        },
        flights: { priced: 5, missing: 3, notRun: 4 },
        missing: [
          { id: "ow:a>b", kind: "flights", reason: "provider_error", detail: "timed out after 10 s" },
          { id: "ow:b>c", kind: "flights", reason: "no_results", detail: "" },
          { id: "ow:c>a", kind: "flights", reason: "no_results", detail: "" },
        ],
      },
    })!;
    expect(describeRunGaps(gaps, nameOf, { dailySpend: ["b"], lodging: ["a", "b"] })).toEqual([
      "Daily spend timed out for Stockholm.",
      "Lodging could not be priced for Stockholm.",
      "Lodging timed out for Stavanger.",
      "2 of 12 flight searches returned no price.",
      "1 flight search timed out.",
      "Search limit for this trip reached. Some prices were not looked up.",
    ]);
  });

  it("words the limit for the refresh result", () => {
    expect(limitNote("daily")).toMatch(/^Daily search limit reached/);
    expect(limitNote("trip")).toMatch(/^Search limit for this trip/);
    expect(limitNote(null)).toBeNull();
  });

  it("leaves out a city a price has since been stored for", () => {
    const gaps = parseRunGaps({ status: "partial", progress: { cities: { a: { dailySpend: "missing" } } } })!;
    expect(describeRunGaps(gaps, nameOf, { dailySpend: [], lodging: [] })).toEqual([]);
  });

  it("does not guess at an unrecognised id", () => {
    expect(flightGapText(parseFlightGap("plan", "plan_rejected"), nameOf)).toBeNull();
  });
});
