import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { citiesInCountry } from "@/domain/countries/countries";
import { MemoryDb } from "../../tests/helpers/memory-store";
import { ServiceError } from "./errors";
import { setOwnBudgetAmount } from "./planning";
import { applyLabAsk, getLabView, getRoutesView, type LabOutcome, type RouteView } from "./routes-view";
import type { QuoteRow } from "./store";
import { advanceTripStage, createTripSetup, saveMyRankingBoard } from "./workspace";

const NOW = new Date("2026-12-01T00:00:00Z");
const code = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: unknown) => x);
  return e instanceof ServiceError ? e.code : e === null ? null : "other";
};
const idOf = (country: string, name: string) => citiesInCountry(country).find((c) => c.name === name)!.id;

// Tokyo is must-visit with a concert on Apr 20. Osaka and Seoul are optional.
const setupInput = {
  baseCurrency: "USD",
  startDate: "2027-04-06",
  endDate: "2027-04-24",
  departureAirport: "YOW",
  countries: [
    { code: "JP", cities: [{ catalogId: idOf("JP", "Tokyo"), mustVisit: true, events: [{ label: "Concert", date: "2027-04-20" }] }, { catalogId: idOf("JP", "Osaka") }] },
    { code: "KR", cities: [{ catalogId: idOf("KR", "Seoul") }] },
  ],
};

function quote(over: Partial<QuoteRow>): QuoteRow {
  return {
    id: randomUUID(),
    kind: "leg",
    mode: "flight",
    fromDestinationId: null,
    toDestinationId: null,
    returnFromDestinationId: null,
    originAirport: null,
    destinationAirport: null,
    durationMinutes: 120,
    returnMinutes: null,
    amountMinor: 10_000,
    currency: "USD",
    adults: 1,
    source: "live",
    scope: "shared",
    provider: "serpapi",
    fetchedAt: "2026-11-28T00:00:00Z",
    expiresAt: null,
    createdBy: null,
    ...over,
  };
}

async function world(opts: { rank?: boolean; prices?: boolean } = {}) {
  const { rank = true, prices = true } = opts;
  const db = new MemoryDb();
  const alice = db.addUser("Alice Chen");
  const bob = db.addUser("Bob Ng");
  const carol = db.addUser("Carol Ito");
  const eve = db.addUser("Eve Outsider");
  const { tripId } = await createTripSetup(db.as(alice), setupInput);
  db.addMember(tripId, bob);
  db.addMember(tripId, carol);
  const A = db.as(alice);
  const B = db.as(bob);
  const C = db.as(carol);
  const dest = (name: string) => db.data(tripId).destinations.find((d) => d.name.startsWith(name))!.id;
  const [tokyo, osaka, seoul] = [dest("Tokyo"), dest("Osaka"), dest("Seoul")] as [string, string, string];
  if (rank) {
    await advanceTripStage(A, { tripId });
    await saveMyRankingBoard(A, { tripId, loveIt: [osaka], sure: [seoul], pass: [] });
    await saveMyRankingBoard(B, { tripId, loveIt: [seoul], sure: [osaka], pass: [] });
    await saveMyRankingBoard(C, { tripId, loveIt: [osaka, seoul], sure: [], pass: [] });
  }
  if (prices) {
    const quotes = db.data(tripId).quotes;
    const price: Record<string, number> = { [tokyo]: 90_000, [osaka]: 95_000, [seoul]: 85_000 };
    for (const id of [tokyo, osaka, seoul]) {
      quotes.push(quote({ fromDestinationId: null, toDestinationId: id, amountMinor: price[id], durationMinutes: 700 }));
      quotes.push(quote({ fromDestinationId: id, toDestinationId: null, amountMinor: price[id], durationMinutes: 700 }));
    }
    const pairs: [string, string, number, number][] = [
      [tokyo, osaka, 90, 12_000],
      [tokyo, seoul, 140, 15_000],
      [osaka, seoul, 130, 14_000],
    ];
    for (const [a, b, minutes, minor] of pairs) {
      quotes.push(quote({ fromDestinationId: a, toDestinationId: b, durationMinutes: minutes, amountMinor: minor }));
      quotes.push(quote({ fromDestinationId: b, toDestinationId: a, durationMinutes: minutes, amountMinor: minor }));
    }
  }
  // Stored live city costs, as the pricing service writes them (mid tier feeds the engine).
  for (const id of [tokyo, osaka, seoul]) {
    for (const [category, low, mid, high] of [["lodging", 6_000, 9_000, 14_000], ["daily_spend", 4_000, 6_000, 9_000]] as const) {
      db.data(tripId).cityCosts.push({
        id: randomUUID(), destinationId: id, category, lowMinor: low, midMinor: mid, highMinor: high, currency: "USD",
        source: category === "lodging" ? "live" : "estimate", provider: category === "lodging" ? "serpapi_google_hotels" : "claude_web_search",
        scope: "shared", pricedCheckIn: null, pricedCheckOut: null, fxRate: null, fxDate: null,
        fetchedAt: "2026-11-28T00:00:00Z", expiresAt: null, createdBy: null,
      });
    }
  }
  return { db, tripId, A, B, C, E: db.as(eve), alice, bob, carol, tokyo, osaka, seoul };
}

const ready = async (view: ReturnType<typeof getRoutesView>) => {
  const v = await view;
  if (v.availability.state !== "ready") throw new Error(`expected ready, got ${v.availability.state}`);
  return { chrome: v.chrome, ...v.availability };
};

describe("getRoutesView availability", () => {
  it("is locked before ranking opens", async () => {
    const { A, tripId } = await world({ rank: false });
    expect((await getRoutesView(A, { tripId }, NOW)).availability).toEqual({ state: "locked" });
  });

  it("waits on members who have not ranked", async () => {
    const { A, B, tripId, osaka, seoul } = await world({ rank: false });
    await advanceTripStage(A, { tripId });
    await saveMyRankingBoard(A, { tripId, loveIt: [osaka, seoul], sure: [], pass: [] });
    await saveMyRankingBoard(B, { tripId, loveIt: [seoul], sure: [osaka], pass: [] });
    expect((await getRoutesView(A, { tripId }, NOW)).availability).toEqual({ state: "waiting", waitingOn: ["Carol Ito"] });
  });

  it("asks for prices when none are saved", async () => {
    const { A, tripId } = await world({ prices: false });
    expect((await getRoutesView(A, { tripId }, NOW)).availability).toEqual({ state: "no_prices" });
  });

  it("explains an infeasible trip with the engine's reasons and drop options", async () => {
    const { A, db, tripId, tokyo, osaka, seoul } = await world();
    // Three cities at 8 nights each cannot fit an 18 night trip.
    db.data(tripId).destinationConstraints = [tokyo, osaka, seoul].map((destinationId) => ({
      destinationId,
      minNights: 8,
      maxNights: null,
      mustInclude: destinationId === tokyo,
      lockPosition: null,
    }));
    const v = await getRoutesView(A, { tripId }, NOW);
    if (v.availability.state !== "none") throw new Error(`expected none, got ${v.availability.state}`);
    expect(v.availability.rejections.map((r) => r.reason)).toContain("min_nights_exceeded");
    expect(v.availability.dropOptions.map((d) => d.name).sort()).toEqual(["Osaka", "Seoul"]);
    expect(v.availability.dropOptions.every((d) => d.feasibleCount > 0)).toBe(true);
    // Messages and names shown to travelers use the short city name, never "Osaka, Japan".
    expect(JSON.stringify(v.availability)).not.toMatch(/Japan|Korea/);
  });

  it("refuses non-members and unknown trips alike", async () => {
    const { E, tripId } = await world();
    expect(await code(getRoutesView(E, { tripId }, NOW))).toBe("not_found");
    expect(await code(getRoutesView(E, { tripId: randomUUID() }, NOW))).toBe("not_found");
    expect(await code(getRoutesView(E, { tripId: "nope" }, NOW))).toBe("invalid_input");
  });
});

describe("getRoutesView routes", () => {
  it("returns dated, priced routes with the viewer's own numbers and honest labels", async () => {
    const { A, tripId } = await world();
    const v = await ready(getRoutesView(A, { tripId }, NOW));
    expect(v.routes.length).toBeGreaterThan(0);
    expect(v.routes[0]!.labels).toContain("most_wanted");
    expect(v.lodgingIncluded).toBe(true);
    expect(v.oldestQuoteAt).toBe("2026-11-28T00:00:00Z");
    for (const r of v.routes) {
      expect(r.startDate >= "2027-04-06" && r.endDate <= "2027-04-24").toBe(true);
      expect(r.cost.total).toBe(r.cost.international + r.cost.intercity + r.cost.lodging + r.cost.daily);
      expect(r.stops.map((s) => s.name)).toContain("Tokyo");
      expect(r.legs).toHaveLength(r.stops.length - 1);
      expect(r.sources).toEqual(["live", "estimate"]);
      expect(r.summary.length).toBeGreaterThan(0);
      expect(r.budget).toBeNull();
    }
  });

  it("shows the viewer's own budget fit and nothing for a viewer without one", async () => {
    const { A, B, tripId } = await world();
    await setOwnBudgetAmount(B, { tripId, amountMinor: 100_000 });
    const mine = await ready(getRoutesView(B, { tripId }, NOW));
    expect(mine.hasBudget).toBe(true);
    expect(mine.routes.every((r) => r.budget !== null && r.budget.headroomMinor === 100_000 - r.cost.total)).toBe(true);
    const other = await ready(getRoutesView(A, { tripId }, NOW));
    expect(other.hasBudget).toBe(false);
    expect(other.routes.every((r) => r.budget === null)).toBe(true);
  });

  it("ignores a budget kept in another currency rather than converting it", async () => {
    const { A, db, tripId, alice } = await world();
    db.data(tripId).budgets.set(alice, { tripId, band: "2k_3k", ceilingMinor: 250_000, currency: "EUR", flexibilityMinor: null });
    const v = await ready(getRoutesView(A, { tripId }, NOW));
    expect(v.hasBudget).toBe(false);
  });

  it("never carries another member's budget or band", async () => {
    const { A, B, C, tripId } = await world();
    await setOwnBudgetAmount(A, { tripId, amountMinor: 123_457_00 });
    await setOwnBudgetAmount(C, { tripId, amountMinor: 76_543_21 });
    await setOwnBudgetAmount(B, { tripId, amountMinor: 301_300_00 });
    const view = await getRoutesView(B, { tripId }, NOW);
    const text = JSON.stringify(view);
    expect(text).not.toContain("12345700");
    expect(text).not.toContain("7654321");
    expect(text).not.toContain("under_2k");
    expect(text).not.toContain("4k_plus");
    expect(text).toContain("headroomMinor");
  });
});

describe("Lab", () => {
  async function lab() {
    const w = await world();
    const routes = await ready(getRoutesView(w.A, { tripId: w.tripId }, NOW));
    // Prefer a route with more than Tokyo so there is something to cut.
    const route = routes.routes.find((r) => r.stops.length >= 3) ?? routes.routes[0]!;
    return { ...w, route };
  }
  const stopsOf = (r: RouteView) => r.stops.map((s) => ({ cityId: s.cityId, nights: s.nights }));
  const okOutcome = (o: LabOutcome) => {
    if (!o.ok) throw new Error(`expected ok: ${o.reasons.join("; ")}`);
    return o;
  };

  it("opens on a returned route with cities, suggestions and the viewer's own budget state", async () => {
    const { A, tripId, route } = await lab();
    const v = await getLabView(A, { tripId }, route.id, NOW);
    expect(v.state).toBe("ready");
    expect(v.baseline?.id).toBe(route.id);
    expect(v.cities.find((c) => c.name === "Tokyo")).toMatchObject({ required: true });
    expect(v.suggestions.length).toBeGreaterThan(0);
    expect(v.suggestions.every((s) => !s.label.includes("Tokyo") || !s.label.startsWith("Remove"))).toBe(true);
  });

  it("reports an unknown route instead of failing", async () => {
    const { A, tripId } = await lab();
    const v = await getLabView(A, { tripId }, '["nope"]', NOW);
    expect(v.state).toBe("unavailable");
    expect(v.message).toContain("no longer one of the options");
  });

  it("prices an edited stop list against the baseline and refuses one the dates cannot hold", async () => {
    const { A, tripId, route } = await lab();
    const stops = stopsOf(route);
    const first = stops[0]!;
    const same = okOutcome(await applyLabAsk(A, { tripId, routeId: route.id, stops, edits: [{ type: "nights", cityId: first.cityId, nights: first.nights }] }, NOW));
    expect(same.diff.nightsDelta).toBe(0);
    expect(same.evaluation.cost.total).toBe(route.cost.total);
    const rejected = await applyLabAsk(A, { tripId, routeId: route.id, stops, edits: [{ type: "nights", cityId: first.cityId, nights: first.nights + 30 }] }, NOW);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.reasons[0]).toMatch(/before Apr 6|after Apr 24|at most/);
  });

  it("refuses to drop the must-visit city and says why", async () => {
    const { A, tripId, route, tokyo } = await lab();
    const out = await applyLabAsk(A, { tripId, routeId: route.id, stops: stopsOf(route), edits: [{ type: "remove", cityId: tokyo }] }, NOW);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reasons[0]).toContain("Tokyo has to stay");
  });

  it("applies a suggested cut as one batch and writes a note from the numbers", async () => {
    const { A, tripId, route } = await lab();
    const v = await getLabView(A, { tripId }, route.id, NOW);
    const cut = v.suggestions.find((s) => s.label.startsWith("Remove"));
    expect(cut).toBeDefined();
    const out = okOutcome(await applyLabAsk(A, { tripId, routeId: route.id, stops: stopsOf(route), edits: cut!.edits }, NOW));
    expect(out.diff.citiesRemoved).toHaveLength(1);
    expect(out.diff.nightsDelta).toBeLessThan(0);
    expect(out.note).toMatch(/^No .+: \d+ nights? shorter/);
    expect(out.note).not.toContain("·");
    expect(out.note).not.toContain("—");
  });

  it("authorizes every action and rejects client claims", async () => {
    const { E, A, tripId, route } = await lab();
    const stops = stopsOf(route);
    expect(await code(applyLabAsk(E, { tripId, routeId: route.id, stops, edits: [{ type: "remove", cityId: "x" }] }, NOW))).toBe("not_found");
    expect(await code(getLabView(E, { tripId }, route.id, NOW))).toBe("not_found");
    const edits = [{ type: "remove" as const, cityId: "x" }];
    expect(await code(applyLabAsk(A, { tripId, routeId: route.id, stops, edits, userId: "someone" }, NOW))).toBe("invalid_input");
    expect(await code(applyLabAsk(A, { tripId, routeId: route.id, stops: [], edits }, NOW))).toBe("invalid_input");
    expect(await code(applyLabAsk(A, { tripId, routeId: route.id, stops, edits: [{ type: "nights", cityId: "a", nights: 0 }] }, NOW))).toBe("invalid_input");
    expect(await code(applyLabAsk(A, { tripId, routeId: route.id, stops, edits: [] }, NOW))).toBe("invalid_input");
  });

  it("keeps every other member's budget and band out of Lab payloads", async () => {
    const { A, B, C, tripId, route } = await lab();
    await setOwnBudgetAmount(A, { tripId, amountMinor: 123_457_00 });
    await setOwnBudgetAmount(C, { tripId, amountMinor: 76_543_21 });
    await setOwnBudgetAmount(B, { tripId, amountMinor: 301_300_00 });
    const view = await getLabView(B, { tripId }, route.id, NOW);
    const out = await applyLabAsk(B, { tripId, routeId: route.id, stops: stopsOf(route), edits: [{ type: "nights", cityId: route.stops[0]!.cityId, nights: route.stops[0]!.nights }] }, NOW);
    const ask = view.suggestions[0]!;
    const asked = await applyLabAsk(B, { tripId, routeId: route.id, stops: stopsOf(route), edits: ask.edits }, NOW);
    for (const payload of [view, out, asked]) {
      const text = JSON.stringify(payload);
      expect(text).not.toContain("12345700");
      expect(text).not.toContain("7654321");
      expect(text).not.toMatch(/under_2k|2k_3k|3k_4k|4k_plus/);
    }
    expect(JSON.stringify(view)).toContain("headroomMinor");
  });
});

describe("getRoutesView saved scenarios", () => {
  it("saves the engine result once and reuses it for any member on the same inputs", async () => {
    const { db, A, B, tripId } = await world();
    await ready(getRoutesView(A, { tripId }, NOW));
    expect(db.data(tripId).scenarios).toHaveLength(1);
    const again = await ready(getRoutesView(B, { tripId }, NOW));
    expect(db.data(tripId).scenarios).toHaveLength(1);
    expect(again.routes.length).toBeGreaterThan(0);
  });

  it("serves the saved result rather than running the engine again", async () => {
    const { db, A, tripId } = await world();
    const first = await ready(getRoutesView(A, { tripId }, NOW));
    const saved = db.data(tripId).scenarios[0]!;
    const result = saved.result as { alternatives: { route: { startDate: string } }[] };
    result.alternatives[0]!.route.startDate = "2027-04-07";
    const second = await ready(getRoutesView(A, { tripId }, NOW));
    expect(second.routes[0]!.startDate).toBe("2027-04-07");
    expect(first.routes[0]!.startDate).not.toBe("2027-04-07");
  });

  it("makes a new scenario when a price changes, and keeps the old one", async () => {
    const { db, A, tripId, osaka } = await world();
    await ready(getRoutesView(A, { tripId }, NOW));
    const q = db.data(tripId).quotes.find((x) => x.toDestinationId === osaka && x.fromDestinationId === null)!;
    q.amountMinor += 5_000;
    await ready(getRoutesView(A, { tripId }, NOW));
    expect(db.data(tripId).scenarios).toHaveLength(2);
    const cost = db.data(tripId).cityCosts.find((c) => c.destinationId === osaka && c.category === "lodging")!;
    cost.midMinor += 100;
    await ready(getRoutesView(A, { tripId }, NOW));
    expect(db.data(tripId).scenarios).toHaveLength(3);
  });

  it("still serves routes when saving the result fails", async () => {
    const { db, A, tripId } = await world();
    const failing = { ...A, insertScenario: async () => { throw new Error("SUPABASE_SECRET_KEY missing"); } };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const view = await ready(getRoutesView(failing, { tripId }, NOW));
    expect(view.routes.length).toBeGreaterThan(0);
    expect(db.data(tripId).scenarios).toHaveLength(0);
    expect(errors).toHaveBeenCalledOnce();
    errors.mockRestore();
  });

  it("never stores a viewer's own mine price, and still uses it for that viewer", async () => {
    const { db, A, B, alice, tripId, osaka } = await world();
    const before = await ready(getRoutesView(B, { tripId }, NOW));
    const storedBefore = JSON.stringify(db.data(tripId).scenarios.map((s) => s.result));
    db.data(tripId).cityCosts.push({
      id: randomUUID(), destinationId: osaka, category: "lodging", lowMinor: 99_000, midMinor: 99_000, highMinor: 99_000, currency: "USD",
      source: "manual", provider: null, scope: "mine", pricedCheckIn: null, pricedCheckOut: null, fxRate: null, fxDate: null,
      fetchedAt: "2026-11-29T00:00:00Z", expiresAt: null, createdBy: alice,
    });
    const mineView = await ready(getRoutesView(A, { tripId }, NOW));
    const bobView = await ready(getRoutesView(B, { tripId }, NOW));
    expect(db.data(tripId).scenarios).toHaveLength(1);
    expect(JSON.stringify(db.data(tripId).scenarios.map((s) => s.result))).toBe(storedBefore);
    expect(bobView.routes.map((r) => r.cost)).toEqual(before.routes.map((r) => r.cost));
    const withOsaka = (v: typeof mineView) => v.routes.filter((r) => r.stops.some((s) => s.name === "Osaka"));
    expect(withOsaka(mineView)[0]!.cost.lodging).toBeGreaterThan(withOsaka(bobView)[0]!.cost.lodging);
  });
});
