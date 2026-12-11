import { describe, expect, it } from "vitest";
import { europeDryRun } from "./catalog";
import { planPerHome } from "./homes";

const home = (id: string, airports: string[]) => ({ ...europeDryRun.home, id, airports });

describe("planPerHome", () => {
  it("shares one group between members with the same airports", () => {
    const r = planPerHome(europeDryRun, [home("a", ["YOW"]), home("b", ["YOW"]), home("c", ["YYZ"])]);
    if (!r.ok) throw new Error("expected ok");
    expect(r.groups.map((g) => g.homeIds)).toEqual([["a", "b"], ["c"]]);
  });

  it("plans long-haul per distinct airport and intercity only once", () => {
    const r = planPerHome(europeDryRun, [home("a", ["YOW"]), home("c", ["YYZ"])]);
    if (!r.ok) throw new Error("expected ok");
    const [g1, g2] = r.groups;
    const jawDeparts = (g: typeof g1) => g?.plan.searches.filter((s) => s.purpose === "long_haul").map((s) => s.legs[0]?.from.join(","));
    expect(new Set(jawDeparts(g1))).toEqual(new Set(["YOW"]));
    expect(new Set(jawDeparts(g2))).toEqual(new Set(["YYZ"]));
    expect(g1?.plan.searches.some((s) => s.purpose === "intercity")).toBe(true);
    expect(g2?.plan.searches.some((s) => s.purpose === "intercity")).toBe(false);
  });

  it("falls back to the input home when no members are given", () => {
    const r = planPerHome(europeDryRun, []);
    expect(r.ok && r.groups).toHaveLength(1);
  });
});
