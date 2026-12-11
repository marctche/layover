// Contracts of the trip-pricing service. Providers and the trip loader are injected, so the
// service runs against fakes in tests and against SerpApi, Claude and the ECB in production.
import type { DailySpendProvider } from "../daily-spend/claude";
import type { LodgingProvider } from "../lodging/claude";
import type { FxProvider } from "../fx/ecb";
import type { SearchParams } from "../serpapi/client";
import type { PlannerInput } from "@/domain/planner/types";
import type { PricingStore, RunReason } from "@/server/pricing-store";

/** What the service reads of a trip. The loader maps stored trip rows into this. */
export interface PricingTrip {
  tripId: string;
  /** The trip currency. Every stored price is in it. */
  currency: string;
  /** City ids are destination ids; `home` is the first member home airport group. */
  planner: PlannerInput;
  /** Per city id: the text to search for and the key the shared daily-spend cache uses. */
  places: Record<string, { label: string; key: string }>;
}

export interface Caps {
  /** Paid calls (SerpApi searches and Claude requests) one run may make. */
  perTrip: number;
  /** Paid calls across all trips since the start of the UTC day. */
  globalDaily: number;
  /** Claude requests (lodging and daily spend, retries included) one run may make. Absent: 3 per city. */
  claudePerRun?: number;
  /** Trip creations per user per rolling 24 h that may start pricing. Absent: no limit here. */
  tripCreationsPerUserDay?: number;
}

export type RunStore = Pick<
  PricingStore,
  | "createPricingRun"
  | "updatePricingRun"
  | "searchesUsedSince"
  | "getProviderResponse"
  | "putProviderResponse"
  | "putProviderFailure"
  | "getDailySpend"
  | "putDailySpend"
  | "insertPricedCityCosts"
  | "insertLiveQuotes"
  | "latestRunWithReason"
  | "countTripCreationRuns"
>;

export interface PricingDeps {
  store: RunStore;
  /** Null when the trip is gone or cannot be planned. */
  loadTrip(tripId: string): Promise<PricingTrip | null>;
  /** One paid SerpApi call (flights only; lodging comes from Claude). */
  search(params: SearchParams): Promise<{ text: string; fetchedAt: string }>;
  dailySpend: DailySpendProvider;
  lodging: LodgingProvider;
  fx: FxProvider;
  caps: Caps;
  now?: () => Date;
  /** Where a failed non-essential write is reported (message only, no secrets or model output). Default console.error. */
  log?: (message: string) => void;
  /** Waits before a retry (default 2 s). Tests pass a no-op. */
  sleep?: (ms: number) => Promise<void>;
}

export type PartState = "priced" | "missing" | "not_run";

export interface CityProgress {
  lodging: PartState | "pending";
  dailySpend: PartState | "pending";
  /** What each lodging tier assumes, from the Claude estimate. */
  lodgingBasis?: { low: string; typical: string; high: string };
  /** Why a part is missing or not run. */
  notes: string[];
}

export interface RunProgress {
  cities: Record<string, CityProgress>;
  flights: { priced: number; missing: number; notRun: number };
  notRun: { id: string; kind: string; reason: string }[];
  missing: { id: string; kind: string; reason: string; detail: string }[];
  /** Which cap left parts unrun: the global daily one, or this trip's own. Absent when nothing was left unrun. */
  capReached?: "daily" | "trip";
  [key: string]: unknown;
}

export interface PricingOutcome {
  runId: string;
  status: "succeeded" | "partial" | "failed";
  searchesUsed: number;
  progress: RunProgress;
}

export interface PricingRequest {
  tripId: string;
  reason: RunReason;
  requestedBy: string | null;
}
