import { describe, expect, it } from "vitest";
import type { RouteDiff } from "./engine/diff";
import { formatDuration, formatNights, formatWhole } from "./format";
import { money } from "./money/money";
import { labNote, routeSummary } from "./narrate";

const names: Record<string, string> = { tk: "Tokyo", sl: "Seoul", bj: "Beijing", ck: "Chongqing" };
const nameOf = (id: string) => names[id] ?? id;

function diff(over: Partial<RouteDiff> = {}): RouteDiff {
  const zero = money(0, "USD");
  return {
    fromId: "a",
    toId: "b",
    viewerCost: { international: zero, intercity: zero, lodging: zero, daily: zero, total: money(-41_000, "USD") },
    travelMinutesDelta: -180,
    nightsDelta: -3,
    nightsByCity: [],
    order: { from: ["tk", "bj"], to: ["tk"], changed: false },
    citiesAdded: [],
    citiesRemoved: ["bj"],
    startDate: { from: "2027-04-06", to: "2027-04-09" },
    endDate: { from: "2027-04-24", to: "2027-04-24" },
    viewerBudget: null,
    ...over,
  };
}

describe("formatting", () => {
  it("formats durations, nights and whole amounts without abbreviations", () => {
    expect(formatDuration(330)).toBe("5h 30m");
    expect(formatDuration(120)).toBe("2h");
    expect(formatDuration(45)).toBe("45m");
    expect(formatNights(1)).toBe("1 night");
    expect(formatNights(-3)).toBe("3 nights");
    expect(formatWhole(money(-41_049, "USD"))).toBe("US$410");
  });
});

describe("labNote", () => {
  it("states what changed using only the diff numbers", () => {
    expect(labNote([{ type: "remove", cityId: "bj" }], diff(), nameOf, "USD")).toBe("No Beijing: 3 nights shorter, starts Apr 9, US$410 less each, 3h less in transit.");
  });

  it("says when the cost does not change and names an addition", () => {
    const d = diff({ nightsDelta: 0, citiesRemoved: [], citiesAdded: ["ck"], viewerCost: { ...diff().viewerCost!, total: money(0, "USD") }, travelMinutesDelta: 150 });
    expect(labNote([{ type: "add", cityId: "ck" }], d, nameOf, "USD")).toBe("Plus Chongqing: same cost each, 2h 30m more in transit.");
  });

  it("collapses three or more edits into a count", () => {
    const edits = [
      { type: "remove", cityId: "bj" },
      { type: "remove", cityId: "sl" },
      { type: "nights", cityId: "tk", nights: 2 },
    ] as const;
    expect(labNote(edits, diff(), nameOf, "USD").startsWith("3 changes:")).toBe(true);
  });
});

describe("routeSummary", () => {
  const base = { nameOf, currency: "USD", travelMinutes: 600, costMinor: 250_000 };

  it("describes the first route on its own", () => {
    expect(routeSummary({ ...base, diff: null, loveIt: { covered: 2, total: 3 } })).toEqual([
      "Includes 2 of your 3 Love it cities.",
      "About US$2,500 each with 10h in transit.",
    ]);
  });

  it("describes later routes against the first", () => {
    const out = routeSummary({ ...base, diff: diff(), loveIt: null });
    expect(out).toEqual(["Drops Beijing.", "US$410 less each and 3h less in transit than the first route."]);
    const swap = routeSummary({ ...base, diff: diff({ citiesAdded: ["ck"] }), loveIt: null });
    expect(swap[0]).toBe("Swaps Beijing for Chongqing.");
  });

  it("never uses a middle dot or an em dash", () => {
    const all = [...routeSummary({ ...base, diff: diff(), loveIt: { covered: 1, total: 1 } }), labNote([{ type: "remove", cityId: "bj" }], diff(), nameOf, "USD")];
    for (const line of all) expect(line).not.toMatch(/[·—]/);
  });
});
