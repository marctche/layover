// Price spike and drop detection after a pricing run. Pure and deterministic: no model, no
// provider, no wording beyond a fixed template. For each member it rebuilds the engine input as
// that member sees it (shared prices plus their own `mine` entries), so a price they entered
// themselves shields them from a refresh of the same item.
import { generateRouteOptions } from "@/domain/engine/generate";
import { formatMoney, minorUnitDigits, money } from "@/domain/money/money";
import { HOME_ID, buildEngineInput, type EngineSnapshot } from "./engine-input";
import type { NewPriceNotification, PriceNotificationRow } from "./pricing-store";

/** Thresholds, confirmed 2026-12-10. */
export const ROUTE_PERCENT = 10;
/** In whole units of the trip currency. */
export const ROUTE_ABSOLUTE_MAJOR = 100;
export const ITEM_PERCENT = 20;

export interface CostSnapshot {
  currency: string;
  /** Keyed by route id. `totalMinor` is the member's own mid-tier per-person total. */
  routes: Record<string, { label: string; totalMinor: number }>;
  /** Keyed by a stable item key: one flight leg or fare, or one city cost. */
  items: Record<string, { label: string; subject: "flight" | "city_cost"; minor: number }>;
}

export interface PriceChange {
  direction: "rise" | "drop";
  subject: "route" | "flight" | "city_cost";
  label: string;
  oldMinor: number;
  newMinor: number;
  currency: string;
}

/** Strips characters that would be markup in the page scripts. Labels come from city names. */
const clean = (s: string) => s.replace(/[<>&"]/g, "").slice(0, 120);

function cityName(names: Map<string, string>, id: string): string {
  return id === HOME_ID ? "Home" : (names.get(id) ?? "City");
}

interface EngineRun {
  forMember(userId: string): CostSnapshot;
}

function runFor(snap: EngineSnapshot, now: Date, viewer: string | undefined): EngineRun {
  const currency = snap.trip.baseCurrency;
  const built = buildEngineInput(snap, now, viewer);
  if (!built.ok) return { forMember: () => ({ currency, routes: {}, items: {} }) };
  const { input } = built;
  const names = new Map(input.cities.map((c) => [c.id, clean(c.name.split(",")[0] ?? c.name)]));
  const items: CostSnapshot["items"] = {};
  for (const leg of input.legs) {
    if (leg.mode !== "flight") continue;
    items[`leg:${leg.from}>${leg.to}`] = { label: `${cityName(names, leg.from)} to ${cityName(names, leg.to)} flight`, subject: "flight", minor: leg.pricePerPerson.price.amountMinor };
  }
  for (const f of input.longHaulFares ?? []) {
    items[`fare:${f.outboundTo}>${f.returnFrom}`] = { label: `Flights ${cityName(names, f.outboundTo)} and ${cityName(names, f.returnFrom)} from home`, subject: "flight", minor: f.pricePerPerson.price.amountMinor };
  }
  for (const c of input.cityCosts) {
    const n = cityName(names, c.cityId);
    items[`city:${c.cityId}:lodging`] = { label: `${n} hotel`, subject: "city_cost", minor: c.lodgingPerPersonPerNight.price.amountMinor };
    items[`city:${c.cityId}:daily`] = { label: `${n} daily spend`, subject: "city_cost", minor: c.dailySpendPerPerson.price.amountMinor };
  }
  const result = generateRouteOptions(input);
  return {
    forMember(userId) {
      const routes: CostSnapshot["routes"] = {};
      if (result.ok) {
        for (const alt of result.alternatives) {
          const mine = alt.route.travelerCosts.find((t) => t.travelerId === userId);
          if (mine) routes[alt.route.id] = { label: alt.route.stops.map((s) => names.get(s.cityId) ?? "City").join(", "), totalMinor: mine.total.amountMinor };
        }
      }
      return { currency, routes, items };
    },
  };
}

/**
 * Each member's route totals and item prices. Members with no `mine` entry share one engine run;
 * a member with their own entries gets a run of their own.
 */
export function captureCosts(snap: EngineSnapshot, now: Date): Map<string, CostSnapshot> {
  const out = new Map<string, CostSnapshot>();
  const hasMine = (userId: string) =>
    snap.cityCosts.some((c) => c.scope === "mine" && c.createdBy === userId) || snap.quotes.some((q) => q.scope === "mine" && q.createdBy === userId);
  const cache = new Map<string, EngineRun>();
  for (const m of snap.members) {
    const viewer = hasMine(m.userId) ? m.userId : undefined;
    const key = viewer ?? "";
    let run = cache.get(key);
    if (!run) {
      run = runFor(snap, now, viewer);
      cache.set(key, run);
    }
    out.set(m.userId, run.forMember(m.userId));
  }
  return out;
}

/** Rises and drops big enough to tell the member about, in a fixed order (routes first, biggest first). */
export function diffCosts(before: CostSnapshot, after: CostSnapshot): PriceChange[] {
  if (before.currency !== after.currency) return [];
  const currency = after.currency;
  const absoluteMinor = ROUTE_ABSOLUTE_MAJOR * 10 ** minorUnitDigits(currency);
  const changes: PriceChange[] = [];
  for (const [id, now] of Object.entries(after.routes)) {
    const was = before.routes[id];
    if (!was) continue;
    const delta = now.totalMinor - was.totalMinor;
    const size = Math.abs(delta);
    if (size === 0) continue;
    const percent = was.totalMinor > 0 && size * 100 >= was.totalMinor * ROUTE_PERCENT;
    if (percent || size >= absoluteMinor) {
      changes.push({ direction: delta > 0 ? "rise" : "drop", subject: "route", label: now.label, oldMinor: was.totalMinor, newMinor: now.totalMinor, currency });
    }
  }
  for (const [id, now] of Object.entries(after.items)) {
    const was = before.items[id];
    if (!was || was.minor <= 0) continue;
    const delta = now.minor - was.minor;
    if (delta !== 0 && Math.abs(delta) * 100 >= was.minor * ITEM_PERCENT) {
      changes.push({ direction: delta > 0 ? "rise" : "drop", subject: now.subject, label: now.label, oldMinor: was.minor, newMinor: now.minor, currency });
    }
  }
  const order = { route: 0, flight: 1, city_cost: 2 } as const;
  return changes.sort((a, b) => order[a.subject] - order[b.subject] || Math.abs(b.newMinor - b.oldMinor) - Math.abs(a.newMinor - a.oldMinor) || a.label.localeCompare(b.label));
}

/** One alert row per change per member. All rows share the refresh's run id, which is the grouping. */
export function buildPriceAlerts(input: {
  tripId: string;
  runId: string;
  pricedAt: string;
  before: Map<string, CostSnapshot>;
  after: Map<string, CostSnapshot>;
}): NewPriceNotification[] {
  const rows: NewPriceNotification[] = [];
  for (const [userId, after] of input.after) {
    const before = input.before.get(userId);
    if (!before) continue;
    for (const c of diffCosts(before, after)) {
      rows.push({ tripId: input.tripId, userId, pricingRunId: input.runId, direction: c.direction, subject: c.subject, label: c.label, oldMinor: c.oldMinor, newMinor: c.newMinor, currency: c.currency, pricedAt: input.pricedAt });
    }
  }
  return rows;
}

type Line = Pick<PriceChange, "direction" | "subject" | "label" | "oldMinor" | "newMinor" | "currency">;

/** Fixed-template text, one line per change. Never model-written. */
export function formatAlertLines(changes: Line[]): string[] {
  return changes.map((c) => {
    const pct = c.oldMinor > 0 ? Math.round((Math.abs(c.newMinor - c.oldMinor) / c.oldMinor) * 100) : null;
    const subject = c.subject === "route" ? "Route " : "";
    const verb = c.direction === "rise" ? "rose" : "fell";
    const amounts = `${formatMoney(money(c.oldMinor, c.currency), "en-US")} to ${formatMoney(money(c.newMinor, c.currency), "en-US")}`;
    return `${subject}${c.label} ${verb}${pct === null ? "" : ` ${pct}%`}: ${amounts}`;
  });
}

export interface BellEntry {
  /** Ids of the stored alerts this entry stands for. */
  ids: string[];
  text: string;
  when: string;
  unread: boolean;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MAX_LINES = 3;

/** One bell entry per refresh, newest first. */
export function groupAlertsForBell(rows: PriceNotificationRow[]): BellEntry[] {
  const byRun = new Map<string, PriceNotificationRow[]>();
  for (const r of rows) byRun.set(r.pricingRunId, [...(byRun.get(r.pricingRunId) ?? []), r]);
  const entries = [...byRun.values()].map((group) => {
    const lines = formatAlertLines(group);
    const shown = lines.slice(0, MAX_LINES).join(". ");
    const extra = lines.length > MAX_LINES ? `. ${lines.length - MAX_LINES} more` : "";
    const d = new Date(group[0]!.pricedAt);
    return {
      ids: group.map((g) => g.id),
      text: clean(`${shown}${extra}`),
      when: `Priced ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`,
      unread: group.some((g) => g.readAt === null),
      at: Date.parse(group[0]!.pricedAt),
    };
  });
  return entries.sort((a, b) => b.at - a.at).map(({ at, ...e }) => (void at, e));
}


export interface AlertDeps {
  loadSnapshot(): Promise<EngineSnapshot>;
  insert(rows: NewPriceNotification[]): Promise<void>;
  now: () => Date;
  log: (message: string) => void;
}

/**
 * Runs a pricing run between two snapshots of what each member sees and stores the alerts under
 * that run. The first run of a trip has no earlier prices, so nothing is stored. Alerting is
 * best effort: any failure here is logged and the run's own result is returned untouched.
 */
export async function withPriceAlerts<T extends { runId: string; status: string }>(deps: AlertDeps, tripId: string, run: () => Promise<T>): Promise<T> {
  let before: Map<string, CostSnapshot> | null = null;
  try {
    before = captureCosts(await deps.loadSnapshot(), deps.now());
  } catch (error) {
    deps.log(`price alerts: could not read prices before the run for ${tripId}: ${error instanceof Error ? error.message.slice(0, 200) : "unknown error"}`);
  }
  const outcome = await run();
  if (!before || outcome.status === "failed") return outcome;
  try {
    const at = deps.now();
    const after = captureCosts(await deps.loadSnapshot(), at);
    await deps.insert(buildPriceAlerts({ tripId, runId: outcome.runId, pricedAt: at.toISOString(), before, after }));
  } catch (error) {
    deps.log(`price alerts: could not store alerts for ${tripId}: ${error instanceof Error ? error.message.slice(0, 200) : "unknown error"}`);
  }
  return outcome;
}
