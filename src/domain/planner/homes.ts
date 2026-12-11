// Long-haul fares depend on where a traveler starts, so the plan is built once per
// distinct home airport list. Members who share airports share searches; intercity
// legs do not depend on home, so only the first group carries them.
import { planSearches } from "./plan";
import type { PlannerError, PlannerHome, PlannerInput, SearchPlan } from "./types";

export interface HomeGroup {
  home: PlannerHome;
  /** Every member home id folded into this group. */
  homeIds: string[];
  plan: Extract<SearchPlan, { ok: true }>;
}

export type HomePlans = { ok: true; groups: HomeGroup[] } | { ok: false; errors: PlannerError[] };

export function planPerHome(input: PlannerInput, homes: readonly PlannerHome[]): HomePlans {
  const distinct = new Map<string, { home: PlannerHome; homeIds: string[] }>();
  for (const home of homes.length > 0 ? homes : [input.home]) {
    const key = home.airports.join(",");
    const entry = distinct.get(key);
    if (entry) entry.homeIds.push(home.id);
    else distinct.set(key, { home, homeIds: [home.id] });
  }

  const groups: HomeGroup[] = [];
  for (const { home, homeIds } of distinct.values()) {
    const plan = planSearches({ ...input, home });
    if (!plan.ok) return plan;
    const first = groups.length === 0;
    groups.push({
      home,
      homeIds,
      plan: first ? plan : { ...plan, searches: plan.searches.filter((s) => s.purpose !== "intercity"), droppedForBudget: [] },
    });
  }
  return { ok: true, groups };
}
