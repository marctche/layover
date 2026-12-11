// An in-memory implementation of the store ports for service-level tests. It stores rows and
// nothing else: authorization is the services' job, so a test that passes here proves the
// service refuses, not that a fake did. Methods a test never reaches throw.
import { randomUUID } from "node:crypto";
import { bandForAmount } from "@/domain/budget/bands";
import { ServiceError } from "@/server/errors";
import type { CityCostRow, PricingStore } from "@/server/pricing-store";
import type {
  AnswerZone,
  BudgetRow,
  CountryRow,
  DestinationConstraintRow,
  DestinationRow,
  FixedEventRow,
  MemberRow,
  PlanningStore,
  PreferenceRow,
  QuoteRow,
  Role,
  ScenarioRow,
  Store,
  TripConstraintsRow,
  TripRow,
  TripStage,
  WorkspaceStore,
} from "@/server/store";

type All = Store & PlanningStore & WorkspaceStore & Pick<PricingStore, "listCityCosts">;

interface TripData {
  trip: TripRow;
  members: Map<string, MemberRow>;
  countries: CountryRow[];
  destinations: DestinationRow[];
  preferences: PreferenceRow[];
  budgets: Map<string, BudgetRow>;
  constraints: TripConstraintsRow | null;
  destinationConstraints: DestinationConstraintRow[];
  fixedEvents: FixedEventRow[];
  scenarios: ScenarioRow[];
  quotes: QuoteRow[];
  cityCosts: CityCostRow[];
}

export class MemoryDb {
  trips = new Map<string, TripData>();
  names = new Map<string, string>();

  addUser(name: string): string {
    const id = randomUUID();
    this.names.set(id, name);
    return id;
  }

  /** Mirrors public.create_trip: the creator becomes the coordinator. */
  createTrip(userId: string, input: { name: string; startDate?: string; endDate?: string; baseCurrency: string }): string {
    const id = randomUUID();
    this.trips.set(id, {
      trip: {
        id,
        name: input.name,
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        status: "planning",
        groupTargetMinor: null,
        baseCurrency: input.baseCurrency,
        stage: "suggest_and_rate",
      },
      members: new Map([[userId, { userId, role: "coordinator", displayName: this.names.get(userId) ?? "", homeAirport: null }]]),
      countries: [],
      destinations: [],
      preferences: [],
      budgets: new Map(),
      constraints: null,
      destinationConstraints: [],
      fixedEvents: [],
      scenarios: [],
      quotes: [],
      cityCosts: [],
    });
    return id;
  }

  addMember(tripId: string, userId: string): void {
    this.data(tripId).members.set(userId, { userId, role: "member", displayName: this.names.get(userId) ?? "", homeAirport: null });
  }

  data(tripId: string): TripData {
    const d = this.trips.get(tripId);
    if (!d) throw new Error("no trip");
    return d;
  }

  /** A store whose session is `userId` (null for signed out). */
  as(userId: string | null): All {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the store closures outlive this call
    const db = this;
    const roleOf = (tripId: string, uid: string): Role | null => db.trips.get(tripId)?.members.get(uid)?.role ?? null;
    const impl: Partial<All> = {
      currentUserId: async () => userId,
      getRole: async (t, u) => roleOf(t, u),
      createTrip: async (input) => db.createTrip(userId as string, input),
      listMyTrips: async (u) =>
        [...db.trips.values()]
          .filter((d) => d.members.has(u))
          .map((d) => ({ id: d.trip.id, name: d.trip.name, startDate: d.trip.startDate, endDate: d.trip.endDate, role: d.members.get(u)!.role })),
      getTrip: async (t) => (userId && roleOf(t, userId) ? db.data(t).trip : null),
      listMembers: async (t) => [...db.data(t).members.values()],
      listDestinations: async (t) => db.data(t).destinations.map((d) => ({ ...d })),
      listPreferences: async (t) => db.data(t).preferences.map((p) => ({ ...p })),
      // Budgets are owner-only, like the database: asking for another user's row yields nothing.
      getBudget: async (t, u) => (u === userId ? (db.data(t).budgets.get(u) ?? null) : null),
      upsertBudget: async (i) => {
        const row: BudgetRow = { tripId: i.tripId, band: i.band, ceilingMinor: i.ceilingMinor, currency: i.currency, flexibilityMinor: i.flexibilityMinor };
        db.data(i.tripId).budgets.set(i.userId, row);
        return row;
      },
      getMemberBands: async (t) =>
        [...db.data(t).budgets.entries()].flatMap(([uid, b]) =>
          b.ceilingMinor !== null ? [{ userId: uid, band: bandForAmount(b.ceilingMinor, b.currency) }] : [],
        ),
      insertDestination: async (i) => {
        const data = db.data(i.tripId);
        const isCoord = roleOf(i.tripId, i.suggestedBy) === "coordinator";
        const row: DestinationRow = {
          id: randomUUID(),
          name: i.name,
          suggestedBy: i.suggestedBy,
          lat: i.lat ?? null,
          lng: i.lng ?? null,
          countryCode: i.countryCode ?? null,
          status: i.status ?? (isCoord ? "accepted" : "suggested"),
        };
        data.destinations.push(row);
        return row;
      },
      deleteDestination: async (t, id) => {
        const data = db.data(t);
        const n = data.destinations.length;
        data.destinations = data.destinations.filter((d) => d.id !== id);
        data.preferences = data.preferences.filter((p) => p.destinationId !== id);
        data.fixedEvents = data.fixedEvents.filter((e) => e.destinationId !== id);
        return data.destinations.length < n;
      },
      getTripConstraints: async (t) => db.data(t).constraints,
      upsertTripConstraints: async (t, row) => ((db.data(t).constraints = row), row),
      listDestinationConstraints: async (t) => db.data(t).destinationConstraints,
      upsertDestinationConstraint: async (t, row) => {
        const data = db.data(t);
        data.destinationConstraints = [...data.destinationConstraints.filter((c) => c.destinationId !== row.destinationId), row];
        return row;
      },
      listFixedEvents: async (t) => db.data(t).fixedEvents.map((e) => ({ ...e })),
      insertFixedEvent: async (t, e) => {
        const row: FixedEventRow = { ...e, id: randomUUID(), status: e.status ?? "accepted" };
        db.data(t).fixedEvents.push(row);
        return row;
      },
      deleteFixedEvent: async (t, id) => {
        const data = db.data(t);
        const n = data.fixedEvents.length;
        data.fixedEvents = data.fixedEvents.filter((e) => e.id !== id);
        return data.fixedEvents.length < n;
      },
      acceptFixedEvent: async (t, id) => {
        const e = db.data(t).fixedEvents.find((x) => x.id === id);
        if (!e) return false;
        e.status = "accepted";
        return true;
      },
      listScenarios: async (t) => db.data(t).scenarios,
      findScenario: async (t, v, h) => db.data(t).scenarios.find((s) => s.engineVersion === v && s.inputHash === h) ?? null,
      insertScenario: async (i) => {
        const list = db.data(i.tripId).scenarios;
        if (list.some((s) => s.engineVersion === i.engineVersion && s.inputHash === i.inputHash)) throw new ServiceError("conflict");
        const row: ScenarioRow = { id: randomUUID(), engineVersion: i.engineVersion, inputHash: i.inputHash, ok: i.ok, createdBy: i.createdBy, createdAt: new Date().toISOString(), result: i.result };
        list.push(row);
        return row;
      },
      listCityCosts: async (t) => db.data(t).cityCosts.map((c) => ({ ...c })),
      listQuotes: async (t) => db.data(t).quotes.map((q) => ({ ...q })),
      listCountries: async (t) => db.data(t).countries.map((c) => ({ ...c })),
      insertCountry: async (i) => {
        const row: CountryRow = { countryCode: i.countryCode, status: i.status, suggestedBy: i.suggestedBy };
        db.data(i.tripId).countries.push(row);
        return row;
      },
      acceptCountry: async (t, code) => {
        const c = db.data(t).countries.find((x) => x.countryCode === code);
        if (!c) return false;
        c.status = "accepted";
        return true;
      },
      deleteCountry: async (t, code) => {
        const data = db.data(t);
        const n = data.countries.length;
        data.countries = data.countries.filter((c) => c.countryCode !== code);
        return data.countries.length < n;
      },
      acceptDestination: async (t, id) => {
        const d = db.data(t).destinations.find((x) => x.id === id);
        if (!d) return false;
        d.status = "accepted";
        return true;
      },
      upsertCityAnswer: async (i) => {
        const data = db.data(i.tripId);
        const existing = data.preferences.find((p) => p.destinationId === i.destinationId && p.userId === i.userId);
        if (existing) {
          existing.zone = i.zone;
          existing.rankOrder = null;
          return { ...existing };
        }
        const row: PreferenceRow = { destinationId: i.destinationId, userId: i.userId, score: null, zone: i.zone, rankOrder: null };
        data.preferences.push(row);
        return { ...row };
      },
      saveMyCityRanking: async (t, zones) => {
        const data = db.data(t);
        const entries: [AnswerZone, string[]][] = [
          ["love_it", zones.loveIt],
          ["sure", zones.sure],
          ["pass", zones.pass],
        ];
        for (const p of data.preferences) if (p.userId === userId) p.rankOrder = null;
        for (const [zone, ids] of entries) {
          ids.forEach((id, i) => {
            const existing = data.preferences.find((p) => p.destinationId === id && p.userId === userId);
            if (existing) Object.assign(existing, { zone, rankOrder: i });
            else data.preferences.push({ destinationId: id, userId: userId as string, score: null, zone, rankOrder: i });
          });
        }
      },
      setTripStage: async (t, stage: TripStage) => {
        db.data(t).trip.stage = stage;
      },
    };
    return new Proxy(impl, {
      get(target, prop: string) {
        if (prop in target) return (target as Record<string, unknown>)[prop];
        if (prop === "then") return undefined;
        return async () => {
          throw new Error(`MemoryDb: ${prop} is not implemented`);
        };
      },
    }) as All;
  }
}
