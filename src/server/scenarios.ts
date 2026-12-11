// Runs the route engine on a saved trip and keeps the result.
import { generateRouteOptions } from "@/domain";
import type { RouteOptionsResult } from "@/domain";
import type { TripInput } from "@/domain/trip/types";
import { requireMember, requireUser } from "./access";
import { ServiceError } from "./errors";
import {
  ENGINE_VERSION,
  buildEngineInput,
  hashEngineInput,
  type EngineInputIssue,
  type EngineSnapshot,
  type ExcludedQuote,
} from "./engine-input";
import { parseInput, tripScopedInput } from "./schemas";
import type { PricingStore } from "./pricing-store";
import type { PlanningStore, ScenarioRow, Store } from "./store";

type Services = Store & PlanningStore & Pick<PricingStore, "listCityCosts">;


/**
 * Reads everything the engine input is built from, and nothing else. It never calls
 * `getBudget`: saved scenarios are visible to the whole group, so a budget-aware run would
 * leak headroom.
 *
 * PARKED (budget access for the engine, decision pending):
 *   A. a SQL function that returns only fit and headroom per traveler, never the ceiling;
 *   B. a secret-key read inside the server plus redaction of the result.
 * Either would plug in here, as an extra field on the snapshot and `budgetCeiling` on the
 * travelers. Neither is implemented. Once budgets enter a run, saved results must be
 * redacted per viewer (see domain/engine/redact.ts) or no longer stored group-visible;
 * today results carry no headroom, so `runScenario` and `listScenarios` return them as saved.
 */
export async function loadEngineSnapshot(store: Services, tripId: string): Promise<EngineSnapshot> {
  const trip = await store.getTrip(tripId);
  if (!trip) throw new ServiceError("not_found");
  const [constraints, members, destinations, destinationConstraints, fixedEvents, preferences, quotes, cityCosts] =
    await Promise.all([
      store.getTripConstraints(tripId),
      store.listMembers(tripId),
      store.listDestinations(tripId),
      store.listDestinationConstraints(tripId),
      store.listFixedEvents(tripId),
      store.listPreferences(tripId),
      store.listQuotes(tripId),
      store.listCityCosts(tripId),
    ]);
  return { trip, constraints, members, destinations, destinationConstraints, fixedEvents, preferences, quotes, cityCosts };
}

export type RunScenarioResult =
  | { ok: true; reused: boolean; scenario: ScenarioRow; excludedQuotes: ExcludedQuote[] }
  | { ok: false; issues: EngineInputIssue[] };

/** Any member can run the engine. The same saved trip and engine version reuse the saved run. */
export async function runScenario(store: Services, raw: unknown, now: Date = new Date()): Promise<RunScenarioResult> {
  const { tripId } = parseInput(tripScopedInput, raw);
  const userId = await requireUser(store);
  await requireMember(store, tripId, userId);

  const built = buildEngineInput(await loadEngineSnapshot(store, tripId), now);
  if (!built.ok) return built;

  const inputHash = hashEngineInput(built.input);
  const existing = await store.findScenario(tripId, ENGINE_VERSION, inputHash);
  if (existing) return { ok: true, reused: true, scenario: existing, excludedQuotes: built.excludedQuotes };

  // Engine failures (no feasible route, invalid input) are results too, and are kept.
  const result: RouteOptionsResult = generateRouteOptions(built.input);
  try {
    const scenario = await store.insertScenario({
      tripId,
      engineVersion: ENGINE_VERSION,
      inputHash,
      input: built.input,
      result,
      ok: result.ok,
      createdBy: userId,
    });
    return { ok: true, reused: false, scenario, excludedQuotes: built.excludedQuotes };
  } catch (error) {
    // A simultaneous identical run won the unique index; return that one.
    if (error instanceof ServiceError && error.code === "conflict") {
      const winner = await store.findScenario(tripId, ENGINE_VERSION, inputHash);
      if (winner) return { ok: true, reused: true, scenario: winner, excludedQuotes: built.excludedQuotes };
    }
    throw error;
  }
}

export interface ScenarioList {
  scenarios: ScenarioRow[];
  /**
   * Hash of the engine input the trip would produce right now, or null when it cannot be
   * built. A scenario whose hash differs (or whose engine version differs) is stale.
   */
  currentInputHash: string | null;
  currentEngineVersion: string;
}

export async function listScenarios(store: Services, raw: unknown, now: Date = new Date()): Promise<ScenarioList> {
  const { tripId } = parseInput(tripScopedInput, raw);
  const userId = await requireUser(store);
  await requireMember(store, tripId, userId);
  const [scenarios, snapshot] = await Promise.all([store.listScenarios(tripId), loadEngineSnapshot(store, tripId)]);
  const built = buildEngineInput(snapshot, now);
  return {
    scenarios,
    currentInputHash: built.ok ? hashEngineInput(built.input) : null,
    currentEngineVersion: ENGINE_VERSION,
  };
}

function isEngineResult(v: unknown): v is RouteOptionsResult {
  if (!v || typeof v !== "object") return false;
  const r = v as { ok?: unknown; alternatives?: unknown; errors?: unknown };
  return r.ok === true ? Array.isArray(r.alternatives) : r.ok === false && Array.isArray(r.errors);
}

/**
 * The engine result for a group-wide input, reused from `route_scenarios` by its hash or computed
 * and saved. The one code path the Routes page and the post-pricing save both use. A failed save
 * is logged and never thrown: saving is a cache, and the fresh result is still correct.
 */
export async function engineResultForHash(
  store: Pick<PlanningStore, "findScenario" | "insertScenario">,
  p: { tripId: string; input: TripInput; hash: string; createdBy: string | null },
): Promise<RouteOptionsResult> {
  const saved = await store.findScenario(p.tripId, ENGINE_VERSION, p.hash);
  if (saved && isEngineResult(saved.result)) return saved.result;
  const result = generateRouteOptions(p.input);
  if (saved) return result; // unreadable saved row: serve a fresh run, leave the row alone
  try {
    await store.insertScenario({ tripId: p.tripId, engineVersion: ENGINE_VERSION, inputHash: p.hash, input: p.input, result, ok: result.ok, createdBy: p.createdBy });
  } catch (error) {
    // A failed write (a concurrent identical insert, a missing secret key, a database hiccup)
    // must not take the caller down.
    if (!(error instanceof ServiceError && error.code === "conflict")) {
      console.error("route scenario save failed", { tripId: p.tripId, error: error instanceof Error ? error.message : "unknown" });
    }
  }
  return result;
}
