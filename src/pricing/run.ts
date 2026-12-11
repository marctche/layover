// Runs a search plan against a provider, verifies each response, and sorts the
// prices into usable and held. The provider is injected, so tests never touch a network.
import { haversineKm } from "@/domain/planner/geo";
import type { LatLng } from "@/domain/planner/geo";
import type { PlannedSearch, PlannerInput } from "@/domain/planner/types";
import { PROVIDER_CONCURRENCY, runBounded } from "./concurrency";
import type { SearchCache } from "./serpapi/cache";
import { ADULTS, CURRENCY, SerpApiError, SerpApiUnbilledError, buildSearchParams } from "./serpapi/client";
import type { SearchParams } from "./serpapi/client";
import { requestFromPlan, reviewPrices, toPricedFare, toPricedLeg, verifySearchResponse } from "./serpapi";
import type { MissingReason, Priced, VerifiedOption, VerifiedSearch } from "./serpapi";

/** An open-jaw is the outbound call plus the departure_token call. */
const OPEN_JAW_CALLS = 2;

export interface RunDeps {
  input: PlannerInput;
  /** Hard limit on uncached calls. */
  maxSearches: number;
  /** One paid call. Cached responses never reach it. */
  search(params: SearchParams): Promise<{ text: string; fetchedAt: string }>;
  cache?: SearchCache;
  /** Called with a provider error body (never cached) so it can be kept for diagnosis. Must not throw. */
  onProviderError?(params: SearchParams, entry: { text: string; fetchedAt: string }): void | Promise<void>;
  /** The trip currency. Defaults to CURRENCY. */
  currency?: string;
  /** Provider calls in flight at once. Defaults to PROVIDER_CONCURRENCY. */
  concurrency?: number;
}

export interface MissingPrice {
  id: string;
  kind: PlannedSearch["kind"];
  reason: MissingReason;
  detail: string;
}

export interface NotRun {
  id: string;
  kind: PlannedSearch["kind"];
  reason: string;
}

export interface RunWarning {
  id: string;
  detail: string;
}

export interface RunResult {
  usable: Priced[];
  held: Priced[];
  warnings: RunWarning[];
  missing: MissingPrice[];
  notRun: NotRun[];
  paidCalls: number;
  cachedCalls: number;
}

type Fetched = { ok: true; search: VerifiedSearch } | { ok: false; reason: MissingReason; detail: string };

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const hasProviderError = (raw: unknown) => typeof (raw as { error?: unknown } | null)?.error === "string";

export async function runPlan(plan: PlannedSearch[], deps: RunDeps): Promise<RunResult> {
  const { input } = deps;
  const currency = deps.currency ?? CURRENCY;
  const cityAt = (id: string): LatLng => {
    if (id === input.home.id) return input.home;
    const c = input.cities.find((x) => x.id === id);
    if (!c) throw new Error(`Search refers to unknown city "${id}"`);
    return c;
  };
  const result: RunResult = { usable: [], held: [], warnings: [], missing: [], notRun: [], paidCalls: 0, cachedCalls: 0 };
  const priced: Priced[] = [];
  /** Paid calls promised to jobs that have started but not yet made them. Reserving first keeps the limit exact under concurrency. */
  let reserved = 0;
  const remaining = () => deps.maxSearches - result.paidCalls - reserved;

  /** Budget one job holds. A job pays by turning a held call into a paid one. */
  interface Lease {
    held: number;
  }
  const reserve = (n: number): Lease | null => {
    if (n > 0 && remaining() < n) return null;
    reserved += n;
    return { held: n };
  };
  /** Makes sure the job holds one call, taking it from the limit if it holds none. False when none is left. */
  const take = (lease: Lease): boolean => {
    if (lease.held > 0) return true;
    if (remaining() < 1) return false;
    reserved++;
    lease.held++;
    return true;
  };
  const giveBack = (lease: Lease) => {
    reserved -= lease.held;
    lease.held = 0;
  };

  /** What one plan item contributes. Merged in plan order so the result does not depend on timing. */
  interface Out {
    priced: Priced[];
    missing: MissingPrice[];
    warnings: RunWarning[];
    notRun: NotRun[];
  }
  const emptyOut = (): Out => ({ priced: [], missing: [], warnings: [], notRun: [] });
  const merge = (outs: Out[]) => {
    for (const o of outs) {
      priced.push(...o.priced);
      result.missing.push(...o.missing);
      result.warnings.push(...o.warnings);
      result.notRun.push(...o.notRun);
    }
  };

  /** A cached response (`hit`) is free; a paid call needs a call held by the lease, taken on demand. */
  async function fetchVerified(
    search: PlannedSearch,
    params: SearchParams,
    legIndex: number,
    lease: Lease,
    hit: { text: string; fetchedAt: string } | null,
  ): Promise<(Fetched & { cached: boolean }) | { unaffordable: true }> {
    let entry = hit;
    if (hit) {
      result.cachedCalls++;
    } else {
      if (!take(lease)) return { unaffordable: true };
      lease.held--;
      reserved--;
      result.paidCalls++;
      try {
        entry = await deps.search(params);
      } catch (err) {
        // Never reached the provider, or refused for auth: not billed, so it does not use up the limit.
        if (err instanceof SerpApiUnbilledError) result.paidCalls--;
        const detail = err instanceof SerpApiError ? err.message : "unexpected error during search";
        return { ok: false, reason: "provider_error", detail, cached: false };
      }
    }
    const raw = parse((entry as { text: string }).text);
    if (!hit && raw !== null && !hasProviderError(raw)) await deps.cache?.put(params, entry as { text: string; fetchedAt: string });
    if (!hit && hasProviderError(raw)) await deps.onProviderError?.(params, entry as { text: string; fetchedAt: string });
    const request = requestFromPlan(search, legIndex, currency, ADULTS);
    const verified = verifySearchResponse(raw, request, (entry as { fetchedAt: string }).fetchedAt);
    return { ok: true, search: verified, cached: hit !== null };
  }

  const note = (out: Out, search: PlannedSearch, verified: VerifiedSearch) => {
    if (verified.ok && verified.rejected.length > 0) {
      const reasons = [...new Set(verified.rejected.map((r) => r.reason))].join(", ");
      out.warnings.push({ id: search.id, detail: `${verified.rejected.length} option(s) rejected (${reasons})` });
    }
  };
  const miss = (out: Out, search: PlannedSearch, reason: MissingReason, detail: string) =>
    out.missing.push({ id: search.id, kind: search.kind, reason, detail });
  const limitReason = (needs: number) => `search limit ${deps.maxSearches} reached: needs ${needs}, ${Math.max(0, remaining())} remaining`;
  const stopFrom = (out: Out, searches: readonly PlannedSearch[], index: number, needs: number) => {
    for (const s of searches.slice(index)) out.notRun.push({ id: s.id, kind: s.kind, reason: limitReason(needs) });
  };
  const cacheGet = async (params: SearchParams) => (await deps.cache?.get(params)) ?? null;
  const limit = deps.concurrency ?? PROVIDER_CONCURRENCY;

  /**
   * Long haul fallback. A kept first/last pair whose open-jaw found nothing (or was held, or
   * failed) is priced as two one-ways instead: home to the first city on the start date, the last
   * city to home on the end date. Only the directions those pairs need, deduplicated. These run after
   * every open-jaw, count toward the same limit, and an unaffordable one is reported as not run.
   */
  async function oneWayFallback(): Promise<void> {
    const skipped = new Set(result.notRun.map((n) => n.id));
    const pricedIds = new Set(priced.filter((p) => p.kind === "open_jaw").map((p) => p.id));
    const failed = plan.filter((s) => s.kind === "open_jaw" && s.purpose === "long_haul" && !skipped.has(s.id) && !pricedIds.has(s.id));
    if (failed.length === 0) return;
    const out = new Map<string, PlannedSearch>();
    const back = new Map<string, PlannedSearch>();
    for (const jaw of failed) {
      const outLeg = jaw.legs[0];
      const backLeg = jaw.legs[1];
      if (!outLeg || !backLeg) continue;
      if (!out.has(jaw.fromPlace)) {
        out.set(jaw.fromPlace, {
          id: `ow:${input.home.id}>${jaw.fromPlace}`,
          kind: "one_way",
          legs: [outLeg],
          purpose: "long_haul",
          fromPlace: input.home.id,
          toPlace: jaw.fromPlace,
          priority: 0,
          billableCost: 1,
          reason: `one-way fallback: no open-jaw fare into ${jaw.fromPlace}`,
        });
      }
      if (!back.has(jaw.toPlace)) {
        back.set(jaw.toPlace, {
          id: `ow:${jaw.toPlace}>${input.home.id}`,
          kind: "one_way",
          legs: [backLeg],
          purpose: "long_haul",
          fromPlace: jaw.toPlace,
          toPlace: input.home.id,
          priority: 0,
          billableCost: 1,
          reason: `one-way fallback: no open-jaw fare out of ${jaw.toPlace}`,
        });
      }
    }
    const extra = [...out.values(), ...back.values()];
    const outs = extra.map(emptyOut);
    const stoppedAt = await runBounded(
      extra,
      limit,
      (search) => cacheGet(buildSearchParams({ kind: "one_way", legs: search.legs, currency })),
      (hit, search, index) => {
        const lease = reserve(hit ? 0 : 1);
        if (!lease) return null;
        return async () => {
          const o = outs[index] as Out;
          const params = buildSearchParams({ kind: "one_way", legs: search.legs, currency });
          const fetched = await fetchVerified(search, params, 0, lease, hit);
          giveBack(lease);
          if ("unaffordable" in fetched) return;
          if (!fetched.ok) {
            miss(o, search, fetched.reason, fetched.detail);
            return;
          }
          note(o, search, fetched.search);
          const km = haversineKm(cityAt(search.fromPlace), cityAt(search.toPlace));
          const r = toPricedLeg(fetched.search, { id: search.id, from: search.fromPlace, to: search.toPlace, km });
          if (r.ok) o.priced.push(r.priced);
          else miss(o, search, r.reason, r.detail);
        };
      },
    );
    if (stoppedAt >= 0) stopFrom(outs[stoppedAt] as Out, extra, stoppedAt, 1);
    merge(outs);
  }

  /** One plan item: a one-way search, or an open-jaw (outbound call, then the return call that needs its departure_token). */
  async function runItem(search: PlannedSearch, o: Out, lease: Lease, firstHit: { text: string; fetchedAt: string } | null, firstParams: SearchParams): Promise<void> {
    const isJaw = search.kind === "open_jaw";
    const first = await fetchVerified(search, firstParams, 0, lease, firstHit);
    if ("unaffordable" in first) {
      o.notRun.push({ id: search.id, kind: search.kind, reason: limitReason(isJaw ? OPEN_JAW_CALLS : 1) });
      return;
    }
    if (!first.ok) {
      miss(o, search, first.reason, first.detail);
      return;
    }
    note(o, search, first.search);

    if (!isJaw) {
      const from = cityAt(search.fromPlace);
      const to = cityAt(search.toPlace);
      const r = toPricedLeg(first.search, { id: search.id, from: search.fromPlace, to: search.toPlace, km: haversineKm(from, to) });
      if (r.ok) o.priced.push(r.priced);
      else miss(o, search, r.reason, r.detail);
      return;
    }

    if (!first.search.ok) {
      miss(o, search, first.search.reason, first.search.detail);
      return;
    }
    const outbound: VerifiedOption | undefined = first.search.options.find((o2) => o2.departureToken);
    if (!outbound?.departureToken) {
      miss(o, search, "no_valid_options", "no verified option carried a departure_token, so the return call was not made");
      return;
    }
    const backParams = buildSearchParams({ kind: "multi_city", legs: search.legs, departureToken: outbound.departureToken, currency });
    const back = await fetchVerified(search, backParams, 1, lease, await cacheGet(backParams));
    if ("unaffordable" in back) {
      o.notRun.push({ id: search.id, kind: search.kind, reason: `search limit ${deps.maxSearches} reached: the return call needs 1, ${Math.max(0, remaining())} remaining` });
      return;
    }
    if (!back.ok) {
      miss(o, search, back.reason, back.detail);
      return;
    }
    note(o, search, back.search);
    const km = haversineKm(input.home, cityAt(search.fromPlace)) + haversineKm(cityAt(search.toPlace), input.home);
    const r = toPricedFare(first.search, back.search, { id: search.id, home: input.home.id, outboundTo: search.fromPlace, returnFrom: search.toPlace, km }, outbound);
    if (r.ok) o.priced.push(r.priced);
    else miss(o, search, r.reason, r.detail);
  }

  // Independent searches run side by side. A return leg still waits for its own departure_token inside runItem.
  const outs = plan.map(emptyOut);
  const stoppedAt = await runBounded(
    plan,
    limit,
    (search) => cacheGet(buildSearchParams({ kind: search.kind === "open_jaw" ? "multi_city" : "one_way", legs: search.legs, currency })),
    (firstHit, search, index) => {
      // An open-jaw holds both calls up front; a cached outbound only needs the return call, taken later if it is not cached too.
      const lease = reserve(firstHit ? 0 : search.kind === "open_jaw" ? OPEN_JAW_CALLS : 1);
      if (!lease) return null;
      const firstParams = buildSearchParams({ kind: search.kind === "open_jaw" ? "multi_city" : "one_way", legs: search.legs, currency });
      return async () => {
        try {
          await runItem(search, outs[index] as Out, lease, firstHit, firstParams);
        } finally {
          giveBack(lease);
        }
      };
    },
  );
  if (stoppedAt >= 0) stopFrom(outs[stoppedAt] as Out, plan, stoppedAt, plan[stoppedAt]?.kind === "open_jaw" ? OPEN_JAW_CALLS : 1);
  merge(outs);

  await oneWayFallback();

  // Home one-ways are transatlantic fares; compared per km with intercity hops they skew the benchmark
  // both ways, so each group is reviewed against its own kind.
  const isHomeLeg = (p: Priced) => p.kind === "one_way" && (p.leg.from === input.home.id || p.leg.to === input.home.id);
  const reviewedGroups = [reviewPrices(priced.filter((p) => !isHomeLeg(p))), reviewPrices(priced.filter(isHomeLeg))];
  result.usable = reviewedGroups.flatMap((g) => g.usable);
  result.held = reviewedGroups.flatMap((g) => g.held);
  for (const p of [...result.usable, ...result.held]) {
    for (const f of p.flags) if (f.severity === "warn") result.warnings.push({ id: p.id, detail: `${f.code}: ${f.detail}` });
  }
  return result;
}
