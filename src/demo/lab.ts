import { diffRoutes } from "@/domain/engine/diff";
import { evaluateRoute, type StopSpec } from "@/domain/engine/evaluate";
import { applyLabEdits, type LabEdit } from "@/domain/engine/lab-edits";
import { redactForViewer } from "@/domain/engine/redact";
import type { RoutePlan } from "@/domain/engine/types";
import { labNote } from "@/domain/narrate";
import type { TripInput } from "@/domain/trip/types";
import type { LabOutcome, LabPageView, LabSuggestion } from "@/server";
import { buildLiveLab, buildLiveLabOutcome, buildLiveRoutes, type LiveLab, type LiveLabOutcome } from "@/ui/v11/live-routes";
import type { LiveTrip } from "@/ui/v11/live";
import { PLAN_NAME, computeDemoRoutes, routeView } from "./engine";
import { CITIES, DEMO_CURRENCY, DEMO_END, DEMO_START, DEMO_TRIP_ID, DEMO_TRIP_NAME, EVENT, cityById, type MemberId } from "./fixture";
import { stageOf, type DemoState } from "./state";

// The Lab on the fixture: the same engine calls the live Lab makes (applyLabEdits, evaluateRoute,
// diffRoutes, labNote), minus the database. Every change reprices on the engine; nothing is saved.

function suggestAsks(input: TripInput, baseline: RoutePlan, stops: readonly StopSpec[]): LabSuggestion[] {
  const inRoute = new Set(stops.map((s) => s.cityId));
  const must = new Set([...(input.mustInclude ?? []), ...input.fixedEvents.map((e) => e.cityId)]);
  const minOf = (id: string) => input.cities.find((c) => c.id === id)?.minNights ?? 1;
  const candidates: LabSuggestion[] = [];
  const push = (label: string, edits: LabEdit[]) => candidates.push({ id: label, label, edits });
  for (const s of stops) if (!must.has(s.cityId)) push(`Remove ${PLAN_NAME(s.cityId)}`, [{ type: "remove", cityId: s.cityId }]);
  [...stops]
    .filter((s) => s.nights > minOf(s.cityId))
    .sort((a, b) => b.nights - a.nights)
    .slice(0, 2)
    .forEach((s) => push(`Shorten ${PLAN_NAME(s.cityId)} by 1 night`, [{ type: "nights", cityId: s.cityId, nights: s.nights - 1 }]));
  for (let i = 0; i + 1 < stops.length && candidates.length < 14; i++) {
    push(`Swap ${PLAN_NAME(stops[i]!.cityId)} and ${PLAN_NAME(stops[i + 1]!.cityId)}`, [{ type: "swap", cityId: stops[i]!.cityId, withCityId: stops[i + 1]!.cityId }]);
  }
  for (const c of input.cities) if (!inRoute.has(c.id)) push(`Add ${PLAN_NAME(c.id)}`, [{ type: "add", cityId: c.id }]);
  const feasible = candidates.filter((c) => {
    const applied = applyLabEdits(input, stops, c.edits);
    return applied.ok && evaluateRoute(input, applied.stops, baseline).ok;
  });
  const cap: Record<string, number> = { Remove: 3, Shorten: 2, Swap: 2, Add: 3 };
  const used: Record<string, number> = {};
  return feasible.filter((c) => {
    const kind = c.label.split(" ")[0]!;
    used[kind] = (used[kind] ?? 0) + 1;
    return used[kind]! <= (cap[kind] ?? 2);
  });
}

/** Free text to edits, with plain patterns and no model. Null when nothing matches. */
export function interpretAsk(text: string, stops: readonly StopSpec[]): LabEdit[] | null {
  const t = text.toLowerCase();
  const named = CITIES.filter((c) => t.includes(c.name.toLowerCase()));
  const first = named[0];
  if (!first) return null;
  const inRoute = (id: string) => stops.find((s) => s.cityId === id);
  if (/\b(remove|drop|skip|without|cut)\b/.test(t)) return [{ type: "remove", cityId: first.id }];
  if (/\bswap\b/.test(t) && named[1]) return [{ type: "swap", cityId: first.id, withCityId: named[1].id }];
  if (/\b(add|include|visit)\b/.test(t) && !inRoute(first.id)) return [{ type: "add", cityId: first.id }];
  const cur = inRoute(first.id);
  if (cur && /\b(more|extra|longer|add)\b/.test(t) && /night|day/.test(t)) return [{ type: "nights", cityId: first.id, nights: cur.nights + 1 }];
  if (cur && /\b(fewer|less|shorter|shorten)\b/.test(t)) return [{ type: "nights", cityId: first.id, nights: cur.nights - 1 }];
  if (cur && /\b(first|start|earlier)\b/.test(t)) return [{ type: "move", cityId: first.id, toIndex: 0 }];
  if (cur && /\b(last|end|later)\b/.test(t)) return [{ type: "move", cityId: first.id, toIndex: stops.length - 1 }];
  return null;
}

const NOT_READY = "Routes are not ready yet. Open Routes to see what is missing.";

function stubLive(state: DemoState): LiveTrip {
  const cities: LiveTrip["cities"] = {};
  for (const c of CITIES) cities[c.code] = { code: c.code, destId: c.id, name: c.name } as LiveTrip["cities"][string];
  void state;
  return { cities } as unknown as LiveTrip;
}

const chrome = (state: DemoState, viewerId: MemberId, role: "coordinator" | "member") => ({ tripId: DEMO_TRIP_ID, tripName: DEMO_TRIP_NAME, viewerRole: role, stage: stageOf(state), startDate: DEMO_START, endDate: DEMO_END, currency: DEMO_CURRENCY, notifications: [] as never[] }) satisfies LabPageView["chrome"] | Record<string, unknown> & { viewerId?: never } & { _?: MemberId } & { _v?: typeof viewerId };

export function demoLabView(state: DemoState, viewerId: MemberId, routeN: number, role: "coordinator" | "member"): LiveLab {
  const live = stubLive(state);
  const computed = computeDemoRoutes(state, viewerId);
  const explain = buildLiveRoutes({ chrome: chrome(state, viewerId, role) as LabPageView["chrome"], availability: computed.availability }, live, []);
  const input = computed.input;
  const count = computed.plans.length;
  const n = Math.min(Math.max(routeN, 1), Math.max(count, 1));
  const baseline = computed.plans[n - 1];
  if (!input || !baseline) {
    return buildLiveLab({ chrome: chrome(state, viewerId, role) as LabPageView["chrome"], state: "unavailable", message: NOT_READY, baseline: null, cities: [], suggestions: [], hasBudget: false, currency: DEMO_CURRENCY }, live, n, 0, [], explain);
  }
  const must = new Set([...(input.mustInclude ?? [])]);
  const events = new Map(input.fixedEvents.map((e) => [e.cityId, e.label]));
  const view: LabPageView = {
    chrome: chrome(state, viewerId, role) as LabPageView["chrome"],
    state: "ready",
    message: null,
    baseline: routeView(redactForViewer(baseline, viewerId), computed.labels[n - 1] ?? [], input, viewerId),
    cities: input.cities.map((c) => {
      const ev = events.get(c.id);
      const reason = ev ? `Fixed: ${ev}` : must.has(c.id) ? "Must-visit" : null;
      return { id: c.id, name: c.name, countryCode: cityById(c.id)?.cc ?? null, minNights: c.minNights, maxNights: c.maxNights ?? null, required: reason !== null, requiredReason: reason };
    }),
    suggestions: suggestAsks(input, baseline, baseline.stops.map((s) => ({ cityId: s.cityId, nights: s.nights }))),
    hasBudget: true,
    currency: DEMO_CURRENCY,
  };
  return buildLiveLab(view, live, n, count, []);
}

export interface DemoLabAsk {
  routeId: string;
  routeN: number;
  stops: StopSpec[];
  edits?: LabEdit[];
  text?: string;
}

export function demoLabOutcome(state: DemoState, viewerId: MemberId, ask: DemoLabAsk): LiveLabOutcome {
  const computed = computeDemoRoutes(state, viewerId);
  const input = computed.input;
  const idx = computed.plans.findIndex((p) => p.id === ask.routeId);
  const baseline = computed.plans[idx];
  if (!input || !baseline) return { ok: false, reasons: [NOT_READY] };
  let edits = ask.edits ?? null;
  if (!edits || edits.length === 0) {
    edits = ask.text ? interpretAsk(ask.text, ask.stops) : null;
    if (!edits) return { ok: false, reasons: ["Try one of the suggestions below."] };
  }
  const applied = applyLabEdits(input, ask.stops, edits);
  if (!applied.ok) return { ok: false, reasons: applied.errors.map((e) => e.message) };
  const evaluated = evaluateRoute(input, applied.stops, baseline);
  if (!evaluated.ok) return { ok: false, reasons: evaluated.errors.map((e) => e.message) };
  const proposed = redactForViewer(evaluated.route, viewerId);
  const diff = diffRoutes(redactForViewer(baseline, viewerId), proposed, viewerId);
  const outcome: LabOutcome = {
    ok: true,
    evaluation: routeView(proposed, [], input, viewerId),
    diff,
    suggestions: suggestAsks(input, baseline, applied.stops),
    note: labNote(edits, diff, PLAN_NAME, DEMO_CURRENCY),
  };
  return buildLiveLabOutcome(outcome, stubLive(state), ask.routeN, DEMO_CURRENCY);
}

export { EVENT };
