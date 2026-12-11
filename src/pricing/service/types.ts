// Contracts of the trip-pricing service. Providers and the trip loader are injected, so the
// service runs against fakes in tests and against SerpApi, Claude and the ECB in production.
import type { DailySpendProvider } from "../daily-spend/claude";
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

export interface StayDates {
  checkIn: string;
  checkOut: string;
}

export interface Caps {
  /** Paid calls (SerpApi searches and Claude requests) one run may make. */
  perTrip: number;
  /** Paid calls across all trips since the start of the UTC day. */
  globalDaily: number;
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
>;

export interface PricingDeps {
  store: RunStore;
  /** Null when the trip is gone or cannot be planned. */
  loadTrip(tripId: string): Promise<PricingTrip | null>;
  /** City stay dates on the Most Wanted route, from the flights stored so far. Null when there is no route. */
  mostWantedStays(tripId: string): Promise<Record<string, StayDates> | null>;
  /** One paid SerpApi call (flights and hotels share it). */
  search(params: SearchParams): Promise<{ text: string; fetchedAt: string }>;
  dailySpend: DailySpendProvider;
  fx: FxProvider;
  caps: Caps;
  now?: () => Date;
  /** Waits before a retry (default 2 s). Tests pass a no-op. */
  sleep?: (ms: number) => Promise<void>;
}

export type PartState = "priced" | "missing" | "not_run";

export interface CityProgress {
  lodging: PartState | "pending";
  dailySpend: PartState | "pending";
  /** Fewer than five nightly rates came back, so the tiers are thin. */
  lodgingThin?: boolean;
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
