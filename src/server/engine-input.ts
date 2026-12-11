// Turns a saved trip into the route engine's input. Pure: rows in, TripInput out, so the
// mapping is unit tested without a database and the engine never sees a guessed value.
import { createHash } from "node:crypto";
import { money } from "@/domain/money/money";
import type { CityCosts, PriceRange, Leg, LongHaulFare, PreferenceBoard, Quote, Traveler, TripInput } from "@/domain/trip/types";
import type { CityCostRow, CostCategory } from "./pricing-store";
import type {
  AnswerZone,
  DestinationConstraintRow,
  DestinationRow,
  FixedEventRow,
  MemberRow,
  PreferenceRow,
  QuoteRow,
  TripConstraintsRow,
  TripRow,
} from "./store";

/** Bump when the engine's behaviour changes, so saved runs are not reused across versions. */
export const ENGINE_VERSION = "2026-12-11.4";

/** The one home every traveler departs from. Per-member home airports are stored but not mapped yet. */
export const HOME_ID = "home";

/**
 * Everything the engine input is built from. There is deliberately no budget field:
 * budget ceilings are private to their owner, and how the engine may use them is an open
 * decision (A: a SQL function that returns only fit and headroom; B: secret key plus
 * redaction). Until then scenarios are budget-free.
 */
export interface EngineSnapshot {
  trip: TripRow;
  constraints: TripConstraintsRow | null;
  members: MemberRow[];
  destinations: DestinationRow[];
  destinationConstraints: DestinationConstraintRow[];
  fixedEvents: FixedEventRow[];
  preferences: PreferenceRow[];
  quotes: QuoteRow[];
  /** Stored city costs the caller may see (shared rows and their own `mine` rows). */
  cityCosts: CityCostRow[];
}

export type EngineInputIssue =
  | { code: "missing_dates"; message: string; missing: string[] }
  | { code: "flexible_dates_unsupported"; message: string }
  | { code: "no_destinations"; message: string };

export type QuoteExclusionReason = "expired" | "currency_mismatch" | "adults_not_one" | "superseded";

export interface ExcludedQuote {
  quoteId: string;
  reason: QuoteExclusionReason;
}

export interface CityCostGap {
  cityId: string;
  category: CostCategory;
}

/** Which stored row fed a city's cost, for source labels and conversion notes on the pages. */
export interface CityCostPick {
  cityId: string;
  category: CostCategory;
  source: CityCostRow["source"];
  fxRate: number | null;
  fxDate: string | null;
  stale: boolean;
}

export type EngineInputResult =
  | {
      ok: true;
      input: TripInput;
      excludedQuotes: ExcludedQuote[];
      /** City costs with no usable stored row. A city missing either is left out of the input, so the engine reports it. */
      missingCityCosts: CityCostGap[];
      /** Costs that are used but past their expiry. */
      staleCityCosts: CityCostGap[];
      /** The row picked for every city and category that has one. */
      cityCostPicks: CityCostPick[];
    }
  | { ok: false; issues: EngineInputIssue[] };

function dateIssues(trip: TripRow, c: TripConstraintsRow | null): EngineInputIssue[] {
  if (trip.startDate && trip.endDate) return [];
  const missing: string[] = [];
  if (!c?.earliestStart) missing.push("earliest_start");
  if (!c?.latestEnd) missing.push("latest_end");
  if (c?.minNights == null) missing.push("min_nights");
  if (c?.maxNights == null) missing.push("max_nights");
  if (missing.length === 0) {
    // A window plus a duration is stored, but the engine plans one fixed date range.
    return [
      {
        code: "flexible_dates_unsupported",
        message: "The trip has an approximate window and length but no confirmed dates; route generation needs confirmed start and end dates.",
      },
    ];
  }
  return [
    {
      code: "missing_dates",
      message: "Set confirmed start and end dates, or an approximate window (earliest start, latest end) and a length (minimum and maximum nights).",
      missing: ["confirmed_dates", ...missing],
    },
  ];
}

const byKey = <T>(key: (t: T) => string) => (a: T, b: T) => {
  const x = key(a);
  const y = key(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

/** Rows written before the suggestion lifecycle have no status and count as accepted. */
const isAccepted = (row: { status?: string }): boolean => row.status !== "suggested";

/**
 * Three-zone boards per member from stored answers. Inside a zone, ranked cities come first in
 * their saved order; cities answered but not yet ranked follow in a stable order.
 */
function buildBoards(preferences: PreferenceRow[], acceptedIds: Set<string>): PreferenceBoard[] {
  const byMember = new Map<string, Record<AnswerZone, PreferenceRow[]>>();
  for (const p of preferences) {
    if (!p.zone || !acceptedIds.has(p.destinationId)) continue;
    const zones = byMember.get(p.userId) ?? { love_it: [], sure: [], pass: [] };
    zones[p.zone].push(p);
    byMember.set(p.userId, zones);
  }
  const order = (a: PreferenceRow, b: PreferenceRow) =>
    (a.rankOrder ?? Number.MAX_SAFE_INTEGER) - (b.rankOrder ?? Number.MAX_SAFE_INTEGER) ||
    (a.destinationId < b.destinationId ? -1 : a.destinationId > b.destinationId ? 1 : 0);
  const ids = (rows: PreferenceRow[]) => rows.sort(order).map((r) => r.destinationId);
  return [...byMember.entries()]
    .map(([travelerId, z]) => ({ travelerId, loveIt: ids(z.love_it), sure: ids(z.sure), pass: ids(z.pass) }))
    .sort(byKey((b) => b.travelerId));
}

const SOURCE_RANK: Record<string, number> = { live: 0, estimate: 1, synthetic: 2 };

const nightsBetween = (from: string, to: string): number => Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));

/**
 * Picks one row per member for a city and category. Order: the viewer's own `mine` manual entry,
 * the newest `shared` manual entry, then live, estimate, synthetic (newest first inside each).
 * Other members' `mine` rows are skipped even if the caller handed them over. With no viewer
 * (group-wide scenarios) no `mine` row counts at all.
 */
function pickCost(rows: CityCostRow[], viewerId: string | undefined, currency: string): CityCostRow | null {
  const usable = rows.filter((r) => r.currency === currency && (r.scope === "shared" || (viewerId !== undefined && r.createdBy === viewerId)));
  const newest = (a: CityCostRow, b: CityCostRow) => Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt);
  const manual = usable.filter((r) => r.source === "manual");
  const mine = manual.filter((r) => r.scope === "mine").sort(newest)[0];
  if (mine) return mine;
  const shared = manual.filter((r) => r.scope === "shared").sort(newest)[0];
  if (shared) return shared;
  return usable.filter((r) => r.source !== "manual").sort((a, b) => (SOURCE_RANK[a.source] ?? 9) - (SOURCE_RANK[b.source] ?? 9) || newest(a, b))[0] ?? null;
}

/** Travelers share rooms two to a room; an odd one out (a solo traveler, the third of three) takes a full room. */
export const ROOM_SIZE = 2;

/** Rooms a group of `travelers` needs. */
export const roomsFor = (travelers: number): number => Math.ceil(Math.max(1, travelers) / ROOM_SIZE);

/**
 * Per-person amounts for one row. Daily spend rows are already per person per day. A machine lodging
 * row is the nightly rate of one room, so a person pays that rate times the rooms the group needs,
 * split over the group (1 traveler pays a full room, 2 pay half each, 3 take 2 rooms and pay two thirds each).
 * A manual `mine` entry is what the member pays; a manual `shared` one is a group total split over every
 * member. A manual lodging stay with known dates is spread over its nights.
 */
function costQuote(row: CityCostRow, memberCount: number, currency: string): { quote: Quote; range: PriceRange } {
  let multiplier = 1;
  let divisor = 1;
  if (row.source === "manual") {
    if (row.scope === "shared") divisor *= Math.max(1, memberCount);
    if (row.category === "lodging" && row.pricedCheckIn && row.pricedCheckOut) divisor *= nightsBetween(row.pricedCheckIn, row.pricedCheckOut);
  } else if (row.category === "lodging") {
    multiplier = roomsFor(memberCount);
    divisor = Math.max(1, memberCount);
  }
  const at = (minor: number) => money(Math.round((minor * multiplier) / divisor), currency);
  const quote: Quote = { price: at(row.midMinor), source: row.source, fetchedAt: row.fetchedAt };
  if (row.provider !== null) quote.provider = row.provider;
  return { quote, range: { low: at(row.lowMinor), high: at(row.highMinor) } };
}

export function buildEngineInput(snap: EngineSnapshot, now: Date, viewerId?: string): EngineInputResult {
  const { trip, constraints } = snap;
  // The coordinator never ranks, so any stored answers of theirs (from before that rule) carry no
  // weight. Their must-visit flags are destination constraints and still apply.
  const coordinatorIds = new Set(snap.members.filter((m) => m.role === "coordinator").map((m) => m.userId));
  const preferences = snap.preferences.filter((p) => !coordinatorIds.has(p.userId));
  const issues = dateIssues(trip, constraints);
  // Suggestions are ratable but not plannable: only accepted cities and events reach the engine.
  const destinations = snap.destinations.filter(isAccepted);
  const fixedEvents = snap.fixedEvents.filter((e) => isAccepted(e) && destinations.some((d) => d.id === e.destinationId));
  if (destinations.length === 0) {
    issues.push({ code: "no_destinations", message: "Add at least one destination." });
  }

  if (issues.length > 0) return { ok: false, issues };

  const currency = trip.baseCurrency;
  const stayOf = new Map(snap.destinationConstraints.map((d) => [d.destinationId, d]));
  const cities = destinations
    .map((d) => {
      const stay = stayOf.get(d.id);
      const city: TripInput["cities"][number] = { id: d.id, name: d.name, minNights: stay?.minNights ?? 1 };
      if (stay?.maxNights != null) city.maxNights = stay.maxNights;
      if (d.lat != null && d.lng != null) {
        city.lat = d.lat;
        city.lng = d.lng;
      }
      return city;
    })
    .sort(byKey((c) => c.id));

  // Budget plug-in point: `budgetCeiling` is never set here. See EngineSnapshot.
  const travelers: Traveler[] = snap.members
    .map((m) => ({ id: m.userId, name: m.displayName.trim() || "Traveler", home: HOME_ID }))
    .sort(byKey((t) => t.id));

  // A refresh adds new machine rows beside the old ones. Per leg or fare, only the newest counts;
  // manual rows are never superseded.
  const quoteKey = (q: QuoteRow) => JSON.stringify([q.kind, q.mode, q.fromDestinationId, q.toDestinationId, q.returnFromDestinationId, q.scope, q.createdBy]);
  const newestMachine = new Map<string, QuoteRow>();
  for (const q of snap.quotes) {
    if (q.source === "manual") continue;
    const best = newestMachine.get(quoteKey(q));
    if (!best || Date.parse(q.fetchedAt) > Date.parse(best.fetchedAt)) newestMachine.set(quoteKey(q), q);
  }

  const excludedQuotes: ExcludedQuote[] = [];
  const legs: Leg[] = [];
  const longHaulFares: LongHaulFare[] = [];
  for (const q of snap.quotes) {
    // A "mine" quote is private to its author: it prices only that member's own view, never a group route.
    if (q.scope === "mine" && (viewerId === undefined || q.createdBy !== viewerId)) continue;
    const reason: QuoteExclusionReason | null =
      q.source !== "manual" && newestMachine.get(quoteKey(q)) !== q
        ? "superseded"
        : q.expiresAt !== null && Date.parse(q.expiresAt) <= now.getTime()
        ? "expired"
        : q.currency !== currency
          ? "currency_mismatch"
          : q.adults !== 1
            ? "adults_not_one"
            : null;
    if (reason) {
      excludedQuotes.push({ quoteId: q.id, reason });
      continue;
    }
    const price: Quote = { price: money(q.amountMinor, q.currency), source: q.source, fetchedAt: q.fetchedAt };
    if (q.provider !== null) price.provider = q.provider;
    if (q.kind === "leg") {
      legs.push({
        from: q.fromDestinationId ?? HOME_ID,
        to: q.toDestinationId ?? HOME_ID,
        mode: q.mode,
        durationMinutes: q.durationMinutes,
        pricePerPerson: price,
      });
    } else {
      longHaulFares.push({
        home: HOME_ID,
        outboundTo: q.toDestinationId as string,
        returnFrom: q.returnFromDestinationId as string,
        outboundMinutes: q.durationMinutes,
        returnMinutes: q.returnMinutes as number,
        pricePerPerson: price,
      });
    }
  }

  const missingCityCosts: CityCostGap[] = [];
  const staleCityCosts: CityCostGap[] = [];
  const cityCosts: CityCosts[] = [];
  const cityCostPicks: CityCostPick[] = [];
  for (const c of cities) {
    const picked = {} as Record<CostCategory, CityCostRow | null>;
    for (const category of ["lodging", "daily_spend"] as const) {
      picked[category] = pickCost(snap.cityCosts.filter((r) => r.destinationId === c.id && r.category === category), viewerId, currency);
      if (!picked[category]) missingCityCosts.push({ cityId: c.id, category });
      else if (picked[category]!.expiresAt !== null && Date.parse(picked[category]!.expiresAt!) <= now.getTime()) staleCityCosts.push({ cityId: c.id, category });
      const row = picked[category];
      if (row) {
        const stale = row.expiresAt !== null && Date.parse(row.expiresAt) <= now.getTime();
        cityCostPicks.push({ cityId: c.id, category, source: row.source, fxRate: row.fxRate, fxDate: row.fxDate, stale });
      }
    }
    if (!picked.lodging || !picked.daily_spend) continue;
    const lodging = costQuote(picked.lodging, snap.members.length, currency);
    const daily = costQuote(picked.daily_spend, snap.members.length, currency);
    cityCosts.push({
      cityId: c.id,
      lodgingPerPersonPerNight: lodging.quote,
      dailySpendPerPerson: daily.quote,
      lodgingRange: lodging.range,
      dailySpendRange: daily.range,
    });
  }

  const input: TripInput = {
    currency,
    startDate: trip.startDate as string,
    endDate: trip.endDate as string,
    cities,
    travelers,
    legs: legs.sort(byKey(canonicalJson)),
    longHaulFares: longHaulFares.sort(byKey(canonicalJson)),
    cityCosts,
    fixedEvents: fixedEvents
      .map((e) => ({ id: e.id, cityId: e.destinationId, startDate: e.startDate, endDate: e.endDate, label: e.label }))
      .sort(byKey((e) => e.id)),
    preferences: preferences
      .filter((p): p is PreferenceRow & { score: number } => p.score !== null && cities.some((c) => c.id === p.destinationId))
      .map((p) => ({ travelerId: p.userId, cityId: p.destinationId, score: p.score as -2 | -1 | 0 | 1 | 2 }))
      .sort(byKey((p) => JSON.stringify([p.travelerId, p.cityId]))),
  };

  // The engine plans exactly the accepted set. mustInclude keeps only the coordinator's real
  // must-visit flags, so an accepted city can still be dropped but a must-visit one cannot.
  input.accepted = cities.map((c) => c.id);
  const acceptedIds = new Set(input.accepted);
  const boards = buildBoards(preferences, acceptedIds);
  if (boards.length > 0) input.preferenceBoards = boards;
  const mustVisit = snap.destinationConstraints
    .filter((d) => d.mustInclude && acceptedIds.has(d.destinationId))
    .map((d) => d.destinationId)
    .sort();
  if (mustVisit.length > 0) input.mustInclude = mustVisit;
  const locked = snap.destinationConstraints
    .filter((d) => d.lockPosition !== null && acceptedIds.has(d.destinationId))
    .sort((a, b) => (a.lockPosition as number) - (b.lockPosition as number))
    .map((d) => d.destinationId);
  if (locked.length > 0) input.lockedOrder = locked;
  if (constraints?.startDestinationId && acceptedIds.has(constraints.startDestinationId)) input.startCity = constraints.startDestinationId;
  if (constraints?.endDestinationId && acceptedIds.has(constraints.endDestinationId)) input.endCity = constraints.endDestinationId;

  // Stored but not read by the engine yet: per-member availability and flexibility, the
  // approximate window and length, per-member home airports and the departure airport
  // label, and budget flexibility (budgets themselves are never loaded, see EngineSnapshot).
  excludedQuotes.sort(byKey((e) => e.quoteId));
  return { ok: true, input, excludedQuotes, missingCityCosts, staleCityCosts, cityCostPicks };
}

/** Recursively sorts object keys so equal inputs always serialise identically. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return v;
  });
}

/** SHA-256 of the canonical input. Arrays are already in a fixed order from buildEngineInput. */
export function hashEngineInput(input: TripInput): string {
  return createHash("sha256").update(canonicalJson(input), "utf8").digest("hex");
}
