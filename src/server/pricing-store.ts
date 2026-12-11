// Typed reads and writes for the Phase 3b tables: city costs, pricing runs, the caches and
// price alerts. Which client you pass decides what works: a signed-in session can read, add
// manual city costs and mark its own alerts read; everything else needs the secret-key client
// (row-level security refuses it for sessions). Nothing here imports a client, so callers and
// tests inject one.
import type { SupabaseClient } from "@supabase/supabase-js";
import { fail, must, mustList, optional, type Row } from "./supabase-store";

export type CostCategory = "lodging" | "daily_spend";
export type CostSource = "live" | "estimate" | "manual" | "synthetic";
export type EntryScope = "shared" | "mine";

export interface CityCostRow {
  id: string;
  destinationId: string;
  category: CostCategory;
  lowMinor: number;
  midMinor: number;
  highMinor: number;
  currency: string;
  source: CostSource;
  provider: string | null;
  scope: EntryScope;
  pricedCheckIn: string | null;
  pricedCheckOut: string | null;
  fxRate: number | null;
  fxDate: string | null;
  fetchedAt: string;
  expiresAt: string | null;
  createdBy: string | null;
}

/** A member's manual price: one number, so low, mid and high are all `amountMinor`. */
export interface NewManualCityCost {
  tripId: string;
  destinationId: string;
  category: CostCategory;
  amountMinor: number;
  currency: string;
  scope: EntryScope;
  pricedCheckIn: string | null;
  pricedCheckOut: string | null;
  createdBy: string;
}

/** A machine-priced row (secret key only). Always shared. */
export interface NewPricedCityCost {
  destinationId: string;
  category: CostCategory;
  lowMinor: number;
  midMinor: number;
  highMinor: number;
  currency: string;
  source: Exclude<CostSource, "manual">;
  provider: string | null;
  pricedCheckIn: string | null;
  pricedCheckOut: string | null;
  fxRate: number | null;
  fxDate: string | null;
  expiresAt: string | null;
  /** Google Hotels page for hand spot-checks. */
  sourceUrl?: string | null;
  /** When the provider answered; the database stamps now() when omitted. */
  fetchedAt?: string;
}

/** A machine-priced flight (secret key only). Always shared and live. */
export interface NewLiveQuote {
  kind: "leg" | "long_haul_fare";
  /** Null for the traveler's home end of a leg, and for a fare. */
  fromDestinationId: string | null;
  toDestinationId: string | null;
  returnFromDestinationId: string | null;
  originAirport: string | null;
  destinationAirport: string | null;
  durationMinutes: number;
  returnMinutes: number | null;
  amountMinor: number;
  currency: string;
  provider: string;
  fetchedAt: string;
  expiresAt: string;
  /** Google Flights page for hand spot-checks. */
  sourceUrl: string | null;
}

/** One stored live quote as the spot-check report lists it. */
export interface LiveQuoteSample {
  id: string;
  tripId: string;
  kind: "leg" | "long_haul_fare";
  originAirport: string | null;
  destinationAirport: string | null;
  amountMinor: number;
  currency: string;
  provider: string | null;
  fetchedAt: string;
  sourceUrl: string | null;
}

export type RunStatus = "queued" | "running" | "succeeded" | "partial" | "failed";
export interface NewProviderFailure {
  cacheKey: string;
  /** The request without the API key. */
  params: Record<string, string>;
  /** The error body, already scrubbed of the key. */
  response: string;
  fetchedAt: Date;
  expiresAt: Date;
}

/** A run still unfinished this long after it was created is treated as abandoned and no longer blocks a new one. */
export const PRICING_STALE_MS = 15 * 60_000;

/** The trip already has a queued or running pricing run (the database allows one per trip). */
export class PricingRunActiveError extends Error {
  constructor(tripId: string) {
    super(`Trip ${tripId} already has a pricing run in progress`);
    this.name = "PricingRunActiveError";
  }
}

/** Set on a run that was refused (cooldown or per-user limit) before it spent anything. */
export const RUN_REFUSED_ERROR = "refused";

export type RunReason = "trip_created" | "scheduled" | "manual_refresh";

export interface PricingRunRow {
  id: string;
  tripId: string;
  status: RunStatus;
  reason: RunReason;
  searchesUsed: number;
  /** Per-city progress and what the caps left unpriced, as written by the pricing service. */
  progress: Record<string, unknown>;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface PricingRunPatch {
  status?: RunStatus;
  searchesUsed?: number;
  progress?: Record<string, unknown>;
  error?: string | null;
  startedAt?: string;
  finishedAt?: string;
}

export interface DailySpendRow {
  cityKey: string;
  year: number;
  currency: string;
  lowMinor: number;
  midMinor: number;
  highMinor: number;
  source: "live" | "estimate";
  provider: string | null;
  fetchedAt: string;
  expiresAt: string | null;
  /** The pages the estimate cites. */
  sources: string[];
  model: string | null;
}

export type NewDailySpend = Omit<DailySpendRow, "fetchedAt">;

export interface NewPriceNotification {
  tripId: string;
  userId: string;
  pricingRunId: string;
  direction: "rise" | "drop";
  subject: "route" | "flight" | "city_cost";
  label: string;
  oldMinor: number;
  newMinor: number;
  currency: string;
  pricedAt: string;
}

export interface PriceNotificationRow extends NewPriceNotification {
  id: string;
  readAt: string | null;
  createdAt: string;
}

const COST_COLUMNS =
  "id, destination_id, category, low_minor, mid_minor, high_minor, currency, source, provider, scope, priced_check_in, priced_check_out, fx_rate, fx_date, fetched_at, expires_at, created_by";
const RUN_COLUMNS = "id, trip_id, status, reason, searches_used, progress, error, created_at, started_at, finished_at";
const DAILY_COLUMNS = "city_key, year, currency, low_minor, mid_minor, high_minor, source, provider, fetched_at, expires_at, sources, model";
const NOTIFICATION_COLUMNS =
  "id, trip_id, user_id, pricing_run_id, direction, subject, label, old_minor, new_minor, currency, priced_at, read_at, created_at";

const nullable = <T>(v: unknown): T | null => (v as T | null | undefined) ?? null;

const toCityCost = (r: Row): CityCostRow => ({
  id: r.id as string,
  destinationId: r.destination_id as string,
  category: r.category as CostCategory,
  lowMinor: Number(r.low_minor),
  midMinor: Number(r.mid_minor),
  highMinor: Number(r.high_minor),
  currency: r.currency as string,
  source: r.source as CostSource,
  provider: nullable(r.provider),
  scope: r.scope as EntryScope,
  pricedCheckIn: nullable(r.priced_check_in),
  pricedCheckOut: nullable(r.priced_check_out),
  // Postgres numeric arrives as a string.
  fxRate: r.fx_rate === null || r.fx_rate === undefined ? null : Number(r.fx_rate),
  fxDate: nullable(r.fx_date),
  fetchedAt: r.fetched_at as string,
  expiresAt: nullable(r.expires_at),
  createdBy: nullable(r.created_by),
});

const toRun = (r: Row): PricingRunRow => ({
  id: r.id as string,
  tripId: r.trip_id as string,
  status: r.status as RunStatus,
  reason: r.reason as RunReason,
  searchesUsed: r.searches_used as number,
  progress: (r.progress as Record<string, unknown> | null) ?? {},
  error: nullable(r.error),
  createdAt: r.created_at as string,
  startedAt: nullable(r.started_at),
  finishedAt: nullable(r.finished_at),
});

const toDaily = (r: Row): DailySpendRow => ({
  cityKey: r.city_key as string,
  year: r.year as number,
  currency: r.currency as string,
  lowMinor: Number(r.low_minor),
  midMinor: Number(r.mid_minor),
  highMinor: Number(r.high_minor),
  source: r.source as "live" | "estimate",
  provider: nullable(r.provider),
  fetchedAt: r.fetched_at as string,
  expiresAt: nullable(r.expires_at),
  sources: Array.isArray(r.sources) ? (r.sources as string[]) : [],
  model: nullable(r.model),
});

const toNotification = (r: Row): PriceNotificationRow => ({
  id: r.id as string,
  tripId: r.trip_id as string,
  userId: r.user_id as string,
  pricingRunId: r.pricing_run_id as string,
  direction: r.direction as "rise" | "drop",
  subject: r.subject as "route" | "flight" | "city_cost",
  label: r.label as string,
  oldMinor: Number(r.old_minor),
  newMinor: Number(r.new_minor),
  currency: r.currency as string,
  pricedAt: r.priced_at as string,
  readAt: nullable(r.read_at),
  createdAt: r.created_at as string,
});

/** Trip stages before approval; these are the trips the scheduled refresh covers. */
const OPEN_STAGES = ["suggest_and_rate", "rank_cities", "compare_routes"];

export interface PricingStore {
  /** Rows the caller may see: shared ones and their own `mine` ones. */
  listCityCosts(tripId: string): Promise<CityCostRow[]>;
  /** Any member, as themselves. The database accepts only manual here. */
  insertManualCityCost(input: NewManualCityCost): Promise<CityCostRow>;
  /** Author, or the coordinator for shared rows. Resolves false when no row went. */
  deleteCityCost(tripId: string, id: string): Promise<boolean>;
  /** Secret key only. */
  insertPricedCityCosts(tripId: string, rows: NewPricedCityCost[]): Promise<void>;
  /** Secret key only. Adds live flight quotes; manual rows and older live rows are left alone. */
  insertLiveQuotes(tripId: string, rows: NewLiveQuote[]): Promise<void>;
  /** Secret key only. Most recent live quotes across trips, for the spot-check report. */
  listLiveQuoteSample(limit: number): Promise<LiveQuoteSample[]>;

  /** Throws `PricingRunActiveError` when the trip already has an unfinished (and not abandoned) run. */
  createPricingRun(input: { tripId: string; reason: RunReason; requestedBy: string | null }): Promise<PricingRunRow>;
  updatePricingRun(id: string, patch: PricingRunPatch): Promise<void>;
  /** Secret key only. Searches recorded by runs created at or after `since`, for the daily cap. */
  searchesUsedSince(since: Date): Promise<number>;
  latestPricingRun(tripId: string): Promise<PricingRunRow | null>;
  /** The newest run with this reason, for the manual refresh limit. */
  latestRunWithReason(tripId: string, reason: RunReason, excludeRunId?: string): Promise<PricingRunRow | null>;
  /** Secret key only. Trip-creation runs this user started at or after `since`, not counting refused ones. */
  countTripCreationRuns(userId: string, since: Date): Promise<number>;
  /** When prices last landed (a succeeded or partial run finished), per trip. Trips never priced are absent. */
  lastPricedByTrip(tripIds: string[]): Promise<Map<string, string>>;

  getDailySpend(cityKey: string, year: number): Promise<DailySpendRow | null>;
  putDailySpend(row: NewDailySpend): Promise<void>;
  /** Null when absent or past its expiry. */
  getProviderResponse(cacheKey: string, now: Date): Promise<{ text: string; fetchedAt: string } | null>;
  putProviderResponse(cacheKey: string, text: string, fetchedAt: Date, expiresAt: Date): Promise<void>;
  /** A provider error body kept for diagnosis. Never read back as a cache hit; expired rows are pruned on write. */
  putProviderFailure(row: NewProviderFailure): Promise<void>;

  insertPriceNotifications(rows: NewPriceNotification[]): Promise<void>;
  listMyNotifications(limit?: number): Promise<PriceNotificationRow[]>;
  markNotificationsRead(ids: string[], now: Date): Promise<void>;

  /** Any member. Feeds the 6-day window of the scheduled refresh. */
  touchTripActivity(tripId: string): Promise<void>;
  /** Secret key only. Trip ids before approval with activity at or after `since`. */
  listTripsActiveSince(since: Date): Promise<string[]>;
}

export function createPricingStore(db: SupabaseClient): PricingStore {
  return {
    async listCityCosts(tripId) {
      return mustList(await db.from("city_costs").select(COST_COLUMNS).eq("trip_id", tripId)).map(toCityCost);
    },

    async insertManualCityCost(c) {
      const row = must(
        await db
          .from("city_costs")
          .insert({
            trip_id: c.tripId,
            destination_id: c.destinationId,
            category: c.category,
            low_minor: c.amountMinor,
            mid_minor: c.amountMinor,
            high_minor: c.amountMinor,
            currency: c.currency,
            source: "manual",
            scope: c.scope,
            priced_check_in: c.pricedCheckIn,
            priced_check_out: c.pricedCheckOut,
            created_by: c.createdBy,
          })
          .select(COST_COLUMNS)
          .single(),
      );
      return toCityCost(row);
    },

    async deleteCityCost(tripId, id) {
      const { data, error } = await db.from("city_costs").delete().eq("trip_id", tripId).eq("id", id).select("id");
      if (error) fail(error);
      return (data ?? []).length > 0;
    },

    async insertPricedCityCosts(tripId, rows) {
      if (rows.length === 0) return;
      const { error } = await db.from("city_costs").insert(
        rows.map((r) => ({
          trip_id: tripId,
          destination_id: r.destinationId,
          category: r.category,
          low_minor: r.lowMinor,
          mid_minor: r.midMinor,
          high_minor: r.highMinor,
          currency: r.currency,
          source: r.source,
          provider: r.provider,
          scope: "shared",
          priced_check_in: r.pricedCheckIn,
          priced_check_out: r.pricedCheckOut,
          fx_rate: r.fxRate,
          fx_date: r.fxDate,
          expires_at: r.expiresAt,
          source_url: r.sourceUrl ?? null,
          fetched_at: r.fetchedAt,
        })),
      );
      if (error) fail(error);
    },

    async insertLiveQuotes(tripId, rows) {
      if (rows.length === 0) return;
      const { error } = await db.from("quotes").insert(
        rows.map((q) => ({
          trip_id: tripId,
          kind: q.kind,
          mode: "flight",
          from_destination_id: q.fromDestinationId,
          to_destination_id: q.toDestinationId,
          return_from_destination_id: q.returnFromDestinationId,
          origin_airport: q.originAirport,
          destination_airport: q.destinationAirport,
          duration_minutes: q.durationMinutes,
          return_minutes: q.returnMinutes,
          amount_minor: q.amountMinor,
          currency: q.currency,
          adults: 1,
          source: "live",
          scope: "shared",
          provider: q.provider,
          fetched_at: q.fetchedAt,
          expires_at: q.expiresAt,
          source_url: q.sourceUrl,
        })),
      );
      if (error) fail(error);
    },

    async listLiveQuoteSample(limit) {
      return mustList(
        await db
          .from("quotes")
          .select("id, trip_id, kind, origin_airport, destination_airport, amount_minor, currency, provider, fetched_at, source_url")
          .eq("source", "live")
          .order("fetched_at", { ascending: false })
          .limit(limit),
      ).map((r) => ({
        id: r.id as string,
        tripId: r.trip_id as string,
        kind: r.kind as "leg" | "long_haul_fare",
        originAirport: nullable<string>(r.origin_airport),
        destinationAirport: nullable<string>(r.destination_airport),
        amountMinor: Number(r.amount_minor),
        currency: r.currency as string,
        provider: nullable<string>(r.provider),
        fetchedAt: r.fetched_at as string,
        sourceUrl: nullable<string>(r.source_url),
      }));
    },

    async searchesUsedSince(since) {
      const rows = mustList(await db.from("pricing_runs").select("searches_used").gte("created_at", since.toISOString()));
      return rows.reduce((n, r) => n + Number(r.searches_used), 0);
    },

    async createPricingRun(input) {
      // A run that died without finishing would hold the trip's one active slot forever: close those first.
      const stale = new Date(Date.now() - PRICING_STALE_MS).toISOString();
      const closed = await db
        .from("pricing_runs")
        .update({ status: "failed", error: "abandoned", finished_at: new Date().toISOString() })
        .eq("trip_id", input.tripId)
        .in("status", ["queued", "running"])
        .lt("created_at", stale);
      if (closed.error) fail(closed.error);
      const res = await db
        .from("pricing_runs")
        .insert({ trip_id: input.tripId, reason: input.reason, requested_by: input.requestedBy })
        .select(RUN_COLUMNS)
        .single();
      // 23505: the unique index allowing one active run per trip.
      if (res.error?.code === "23505") throw new PricingRunActiveError(input.tripId);
      return toRun(must(res));
    },

    async updatePricingRun(id, patch) {
      const body: Record<string, unknown> = {};
      if (patch.status !== undefined) body.status = patch.status;
      if (patch.searchesUsed !== undefined) body.searches_used = patch.searchesUsed;
      if (patch.progress !== undefined) body.progress = patch.progress;
      if (patch.error !== undefined) body.error = patch.error;
      if (patch.startedAt !== undefined) body.started_at = patch.startedAt;
      if (patch.finishedAt !== undefined) body.finished_at = patch.finishedAt;
      const { error } = await db.from("pricing_runs").update(body).eq("id", id);
      if (error) fail(error);
    },

    async latestPricingRun(tripId) {
      const row = optional(
        await db
          .from("pricing_runs")
          .select(RUN_COLUMNS)
          .eq("trip_id", tripId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      );
      return row ? toRun(row) : null;
    },

    async latestRunWithReason(tripId, reason, excludeRunId) {
      let q = db.from("pricing_runs").select(RUN_COLUMNS).eq("trip_id", tripId).eq("reason", reason);
      if (excludeRunId) q = q.neq("id", excludeRunId);
      const row = optional(await q.order("created_at", { ascending: false }).limit(1).maybeSingle());
      return row ? toRun(row) : null;
    },

    async countTripCreationRuns(userId, since) {
      const { count, error } = await db
        .from("pricing_runs")
        .select("id", { count: "exact", head: true })
        .eq("requested_by", userId)
        .eq("reason", "trip_created")
        .gte("created_at", since.toISOString())
        .or(`error.is.null,error.neq.${RUN_REFUSED_ERROR}`);
      if (error) fail(error);
      return count ?? 0;
    },

    async lastPricedByTrip(tripIds) {
      const out = new Map<string, string>();
      if (tripIds.length === 0) return out;
      const rows = mustList(
        await db
          .from("pricing_runs")
          .select("trip_id, finished_at")
          .in("trip_id", tripIds)
          .in("status", ["succeeded", "partial"])
          .not("finished_at", "is", null)
          .order("finished_at", { ascending: false }),
      );
      for (const r of rows) if (!out.has(r.trip_id as string)) out.set(r.trip_id as string, r.finished_at as string);
      return out;
    },

    async getDailySpend(cityKey, year) {
      const row = optional(
        await db.from("daily_spend_cache").select(DAILY_COLUMNS).eq("city_key", cityKey).eq("year", year).maybeSingle(),
      );
      return row ? toDaily(row) : null;
    },

    async putDailySpend(r) {
      const { error } = await db.from("daily_spend_cache").upsert(
        {
          city_key: r.cityKey,
          year: r.year,
          currency: r.currency,
          low_minor: r.lowMinor,
          mid_minor: r.midMinor,
          high_minor: r.highMinor,
          source: r.source,
          provider: r.provider,
          fetched_at: new Date().toISOString(),
          expires_at: r.expiresAt,
          sources: r.sources,
          model: r.model,
        },
        { onConflict: "city_key,year" },
      );
      if (error) fail(error);
    },

    async getProviderResponse(cacheKey, now) {
      const row = optional(
        await db
          .from("provider_cache")
          .select("response, fetched_at")
          .eq("cache_key", cacheKey)
          .gt("expires_at", now.toISOString())
          .maybeSingle(),
      );
      return row ? { text: row.response as string, fetchedAt: row.fetched_at as string } : null;
    },

    async putProviderResponse(cacheKey, text, fetchedAt, expiresAt) {
      const { error } = await db.from("provider_cache").upsert(
        { cache_key: cacheKey, response: text, fetched_at: fetchedAt.toISOString(), expires_at: expiresAt.toISOString() },
        { onConflict: "cache_key" },
      );
      if (error) fail(error);
    },

    async putProviderFailure(row) {
      const { error } = await db.from("provider_failures").insert({
        cache_key: row.cacheKey,
        params: row.params,
        response: row.response,
        fetched_at: row.fetchedAt.toISOString(),
        expires_at: row.expiresAt.toISOString(),
      });
      if (error) fail(error);
      // Short-lived diagnostics: drop whatever has expired. A failed prune is harmless.
      await db.from("provider_failures").delete().lt("expires_at", row.fetchedAt.toISOString());
    },

    async insertPriceNotifications(rows) {
      if (rows.length === 0) return;
      const { error } = await db.from("price_notifications").insert(
        rows.map((n) => ({
          trip_id: n.tripId,
          user_id: n.userId,
          pricing_run_id: n.pricingRunId,
          direction: n.direction,
          subject: n.subject,
          label: n.label,
          old_minor: n.oldMinor,
          new_minor: n.newMinor,
          currency: n.currency,
          priced_at: n.pricedAt,
        })),
      );
      if (error) fail(error);
    },

    async listMyNotifications(limit = 50) {
      // Row-level security limits this to the signed-in member's own alerts.
      return mustList(
        await db
          .from("price_notifications")
          .select(NOTIFICATION_COLUMNS)
          .order("created_at", { ascending: false })
          .limit(limit),
      ).map(toNotification);
    },

    async markNotificationsRead(ids, now) {
      if (ids.length === 0) return;
      const { error } = await db.from("price_notifications").update({ read_at: now.toISOString() }).in("id", ids);
      if (error) fail(error);
    },

    async touchTripActivity(tripId) {
      const { error } = await db.rpc("touch_trip_activity", { p_trip_id: tripId });
      if (error) fail(error);
    },

    async listTripsActiveSince(since) {
      return mustList(
        await db
          .from("trips")
          .select("id")
          .gte("last_activity_at", since.toISOString())
          .in("stage", OPEN_STAGES),
      ).map((r) => r.id as string);
    },
  };
}
