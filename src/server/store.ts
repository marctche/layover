// The data layer the services depend on. Implemented over Supabase in supabase-store.ts
// and replaced by an in-memory fake in tests.

import type { BudgetBand } from "@/domain/budget/bands";

export type Role = "coordinator" | "member";

export interface TripRow {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
  status: string;
  groupTargetMinor: number | null;
  baseCurrency: string;
  stage: TripStage;
}

export type TripStage = "suggest_and_rate" | "rank_cities" | "compare_routes" | "approved";
export type SuggestionStatus = "suggested" | "accepted";
export type AnswerZone = "love_it" | "sure" | "pass";

export interface MemberRow {
  userId: string;
  role: Role;
  displayName: string;
  homeAirport: string | null;
}

export interface DestinationRow {
  id: string;
  name: string;
  suggestedBy: string;
  /** From the city search; null for destinations added without a catalog match. */
  lat?: number | null;
  lng?: number | null;
  /** ISO 3166 alpha-2. Null only for rows written before countries existed. */
  countryCode?: string | null;
  /** Suggested until the coordinator accepts it. Only accepted cities enter route planning. */
  status?: SuggestionStatus;
}

export interface PreferenceRow {
  destinationId: string;
  userId: string;
  /** Legacy -2..2 score; null for rows written as a three-zone answer. */
  score: number | null;
  /** The open answer (and, once ranked, the zone the card sits in). */
  zone?: AnswerZone | null;
  /** Position inside the zone, 0 first. Null until the member ranks. */
  rankOrder?: number | null;
}

export interface CountryRow {
  countryCode: string;
  status: SuggestionStatus;
  suggestedBy: string;
}

export interface BudgetRow {
  tripId: string;
  /** The band the amount falls in, derived by the database. Always set when an amount is. */
  band: BudgetBand | null;
  /** The exact budget the owner typed, in minor units of `currency`. Owner-only. Null only for a legacy row that has a band and no amount. */
  ceilingMinor: number | null;
  /** May differ from the trip currency. Stored as entered, never converted. */
  currency: string;
  /** How far above the ceiling the owner would stretch, in `currency`. */
  flexibilityMinor: number | null;
}

export interface MemberBand {
  userId: string;
  band: BudgetBand;
}

export interface InviteRow {
  id: string;
  tripId: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface TripSummary {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
  role: Role;
}

/** The only facts a signed-out visitor sees about an invite. */
export interface InvitePreview {
  tripName: string;
  inviterName: string;
  memberCount: number;
  /** Null until the coordinator sets dates. */
  startDate: string | null;
  endDate: string | null;
  /** IATA code, null until the coordinator sets it. */
  departureAirport: string | null;
}

export interface Store {
  /** The caller's display name. Null when there is no profile row. Empty until onboarding. */
  getDisplayName(userId: string): Promise<string | null>;
  setDisplayName(userId: string, displayName: string): Promise<void>;
  /** Trips the given user belongs to. Row-level security also limits the rows. */
  listMyTrips(userId: string): Promise<TripSummary[]>;
  /** Works signed out. Null for unknown, expired, revoked and malformed tokens alike. */
  getInvitePreview(token: string): Promise<InvitePreview | null>;
  /** The trip id behind a live invite when the caller already belongs to it, else null. */
  getTripIfMember(token: string): Promise<string | null>;

  /** The authenticated user, verified with the auth server. Null when signed out. */
  currentUserId(): Promise<string | null>;

  createTrip(input: {
    name: string;
    startDate?: string;
    endDate?: string;
    groupTargetMinor?: number;
    baseCurrency: string;
  }): Promise<string>;
  /** Coordinator-only in the database. Deletes the membership, preferences and budget. */
  removeMember(tripId: string, userId: string): Promise<void>;
  getRole(tripId: string, userId: string): Promise<Role | null>;
  getTrip(tripId: string): Promise<TripRow | null>;
  listMembers(tripId: string): Promise<MemberRow[]>;
  listDestinations(tripId: string): Promise<DestinationRow[]>;
  listPreferences(tripId: string): Promise<PreferenceRow[]>;
  /** Only ever called with the caller's own id. */
  getBudget(tripId: string, userId: string): Promise<BudgetRow | null>;

  insertInvite(input: {
    tripId: string;
    tokenHash: string;
    createdBy: string;
    expiresAt: string;
  }): Promise<InviteRow>;
  getInvite(inviteId: string): Promise<InviteRow | null>;
  /** Invitations for a trip, newest first. Row-level security returns rows only to the coordinator. Never includes token hashes. */
  listInvites(tripId: string): Promise<InviteRow[]>;
  revokeInvite(inviteId: string): Promise<void>;
  /** Hashing and all checks happen in the database. Throws ServiceError. */
  joinWithInvite(token: string): Promise<string>;

  insertDestination(input: {
    tripId: string;
    name: string;
    suggestedBy: string;
    lat?: number;
    lng?: number;
    countryCode?: string;
    /** Omitted: the database decides (coordinator accepted, member suggested). */
    status?: SuggestionStatus;
  }): Promise<DestinationRow>;
  /** Coordinator only in the database. Resolves false when no row was removed. Dependent rows cascade. */
  deleteDestination(tripId: string, destinationId: string): Promise<boolean>;
  upsertPreference(input: {
    tripId: string;
    destinationId: string;
    userId: string;
    score: number;
  }): Promise<PreferenceRow>;
  upsertBudget(input: {
    tripId: string;
    userId: string;
    band: BudgetBand;
    ceilingMinor: number;
    currency: string;
    flexibilityMinor: number | null;
  }): Promise<BudgetRow>;
  /** Band per member for members of the trip who set a budget (security definer function). Never amounts. */
  getMemberBands(tripId: string): Promise<MemberBand[]>;
}

export interface AuthGateway {
  sendMagicLink(email: string, redirectTo: string): Promise<void>;
  exchangeCode(code: string): Promise<boolean>;
  /** Starts the Google flow and returns the provider URL to send the browser to. */
  googleSignInUrl(redirectTo: string): Promise<string>;
  /** True when the code was valid and a session cookie was set. */
  verifyEmailCode(email: string, code: string): Promise<boolean>;
  /** Ends the session on this device only. */
  signOut(): Promise<void>;
}

// Planning constraints, quotes and saved engine runs. Kept as a separate contract so the
// services that do not need it (and their test fakes) stay unchanged.

export interface TripConstraintsRow {
  departureAirport: string | null;
  startDestinationId: string | null;
  endDestinationId: string | null;
  earliestStart: string | null;
  latestEnd: string | null;
  minNights: number | null;
  maxNights: number | null;
}

export interface DestinationConstraintRow {
  destinationId: string;
  minNights: number;
  maxNights: number | null;
  mustInclude: boolean;
  lockPosition: number | null;
}

export interface FixedEventRow {
  id: string;
  destinationId: string;
  label: string;
  startDate: string;
  endDate: string;
  /** Only accepted events constrain the engine. Optional for rows built before statuses existed. */
  status?: SuggestionStatus;
  suggestedBy?: string | null;
}

export interface AvailabilityRow {
  userId: string;
  flexibilityDays: number;
  ranges: { startDate: string; endDate: string }[];
}

export type QuoteKind = "leg" | "long_haul_fare";
export type QuoteSource = "live" | "manual" | "estimate" | "synthetic";
export type TravelMode = "flight" | "train" | "bus";

export interface QuoteRow {
  id: string;
  kind: QuoteKind;
  mode: TravelMode;
  fromDestinationId: string | null;
  toDestinationId: string | null;
  returnFromDestinationId: string | null;
  originAirport: string | null;
  destinationAirport: string | null;
  durationMinutes: number;
  returnMinutes: number | null;
  amountMinor: number;
  currency: string;
  adults: number;
  source: QuoteSource;
  /** `mine`: counts for its author only. Machine-written rows are always `shared`. */
  scope: "shared" | "mine";
  provider: string | null;
  fetchedAt: string;
  expiresAt: string | null;
  createdBy: string | null;
}

export type NewManualQuote = Omit<QuoteRow, "id" | "source" | "fetchedAt" | "createdBy" | "adults" | "provider" | "scope"> & {
  scope?: "shared" | "mine";
  tripId: string;
  createdBy: string;
};

export interface ScenarioRow {
  id: string;
  engineVersion: string;
  inputHash: string;
  ok: boolean;
  createdBy: string | null;
  createdAt: string;
  /** Stored JSON. Written through the app, but a member's session could write any shape. */
  result: unknown;
}

export interface PlanningStore {
  /** Coordinator only in the database. Both null clears the confirmed dates. */
  setTripDates(tripId: string, startDate: string | null, endDate: string | null): Promise<void>;
  getTripConstraints(tripId: string): Promise<TripConstraintsRow | null>;
  upsertTripConstraints(tripId: string, row: TripConstraintsRow): Promise<TripConstraintsRow>;
  listDestinationConstraints(tripId: string): Promise<DestinationConstraintRow[]>;
  upsertDestinationConstraint(tripId: string, row: DestinationConstraintRow): Promise<DestinationConstraintRow>;
  listFixedEvents(tripId: string): Promise<FixedEventRow[]>;
  insertFixedEvent(tripId: string, event: Omit<FixedEventRow, "id">): Promise<FixedEventRow>;
  /** Coordinator only. Resolves false when no row changed. */
  acceptFixedEvent(tripId: string, eventId: string): Promise<boolean>;
  /** Resolves false when no row was removed (unknown id, other trip, or not allowed). */
  deleteFixedEvent(tripId: string, eventId: string): Promise<boolean>;

  listAvailability(tripId: string): Promise<AvailabilityRow[]>;
  /** Replaces the caller's own availability atomically. */
  setMyAvailability(tripId: string, flexibilityDays: number, ranges: { startDate: string; endDate: string }[]): Promise<void>;

  listQuotes(tripId: string): Promise<QuoteRow[]>;
  insertManualQuote(quote: NewManualQuote): Promise<QuoteRow>;
  deleteQuote(tripId: string, quoteId: string): Promise<boolean>;

  listScenarios(tripId: string): Promise<ScenarioRow[]>;
  findScenario(tripId: string, engineVersion: string, inputHash: string): Promise<ScenarioRow | null>;
  insertScenario(input: {
    tripId: string;
    engineVersion: string;
    inputHash: string;
    input: unknown;
    result: unknown;
    ok: boolean;
    /** Null when the server saved it after a pricing run, with no member acting. */
    createdBy: string | null;
  }): Promise<ScenarioRow>;
}

/** Workspace v1: countries, suggestion lifecycle, three-zone answers and the planning stage. */
export interface WorkspaceStore {
  listCountries(tripId: string): Promise<CountryRow[]>;
  /** Members may insert suggested rows; the coordinator may insert either status. */
  insertCountry(input: { tripId: string; countryCode: string; status: SuggestionStatus; suggestedBy: string }): Promise<CountryRow>;
  /** Coordinator only. Resolves false when no row changed. */
  acceptCountry(tripId: string, countryCode: string): Promise<boolean>;
  /** Coordinator only. Removes the country row only; its cities are removed by the service. */
  deleteCountry(tripId: string, countryCode: string): Promise<boolean>;
  /** Coordinator only. Resolves false when no row changed. */
  acceptDestination(tripId: string, destinationId: string): Promise<boolean>;
  /** The caller's own open answer. Clears any rank position inside the previous zone. */
  upsertCityAnswer(input: { tripId: string; destinationId: string; userId: string; zone: AnswerZone }): Promise<PreferenceRow>;
  /** Replaces the caller's ordered board atomically (one transaction in the database). */
  saveMyCityRanking(tripId: string, zones: { loveIt: string[]; sure: string[]; pass: string[] }): Promise<void>;
  /** Coordinator only. */
  setTripStage(tripId: string, stage: TripStage): Promise<void>;
}
