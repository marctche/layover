import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { citiesInCountry } from "@/domain/countries/countries";
import { buildLiveTrip } from "@/ui/v11/live";
import { buildLiveLab, buildLiveLabOutcome, buildLiveRoutes, headlineCost } from "@/ui/v11/live-routes";
import { parseRunGaps } from "./pricing-gaps";
import { swapInLiveLab } from "@/ui/v11/page";
import { MemoryDb } from "../../tests/helpers/memory-store";
import { ServiceError } from "./errors";
import { setOwnBudgetAmount } from "./planning";
import { saveRoutesAfterRun } from "./pricing-run";
import { applyLabAsk, getLabView, getRoutesView, type LabOutcome, type RouteView } from "./routes-view";
import type { QuoteRow } from "./store";
import { createTripSetup, saveMyRankingBoard } from "./workspace";
import { getTripWorkspaceView } from "./workspace-views";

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
    // Ranking is open from the start and the coordinator (Alice) never ranks.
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
  // Stored live city costs, as the pricing service writes them (mid tier feeds the engine). Lodging is a room rate: three members take two rooms, so each pays two thirds (60 / 90 / 140 per person).
  for (const id of [tokyo, osaka, seoul]) {
    for (const [category, low, mid, high] of [["lodging", 9_000, 13_500, 21_000], ["daily_spend", 4_000, 6_000, 9_000]] as const) {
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
  it("waits on every member, not the coordinator, before anyone has ranked", async () => {
    const { A, tripId } = await world({ rank: false });
    expect((await getRoutesView(A, { tripId }, NOW)).availability).toEqual({ state: "waiting", waitingOn: ["Bob Ng", "Carol Ito"] });
  });

  it("waits on members who have not ranked", async () => {
    const { A, B, tripId, osaka, seoul } = await world({ rank: false });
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

describe("getRoutesView cost detail", () => {
  it("brackets the cost with the low and high price tiers and labels each part's source", async () => {
    const { A, tripId } = await world();
    const v = await ready(getRoutesView(A, { tripId }, NOW));
    for (const r of v.routes) {
      const nights = r.totalNights;
      // Every city is stored at 60 / 90 / 140 lodging and 40 / 60 / 90 daily, so the tiers are exact.
      expect(r.cost.lodging).toBe(9_000 * nights);
      expect(r.cost.lodgingRange).toEqual({ low: 6_000 * nights, typical: 9_000 * nights, high: 14_000 * nights });
      expect(r.cost.dailyRange).toEqual({ low: 4_000 * nights, typical: r.cost.daily, high: 9_000 * nights });
      expect(r.cost.range.typical).toBe(r.cost.total);
      expect(r.cost.range.low).toBe(r.cost.total - 3_000 * nights - 2_000 * nights);
      expect(r.cost.range.high).toBe(r.cost.total + 5_000 * nights + 3_000 * nights);
      expect(r.partSources).toEqual({ international: ["live"], intercity: ["live"], lodging: ["live"], daily: ["estimate"] });
      expect(r.fx).toEqual([]);
      expect(r.staleCities).toEqual([]);
    }
  });

  it("states the conversion rate and date behind a converted price", async () => {
    const { A, db, tripId } = await world();
    for (const c of db.data(tripId).cityCosts) if (c.category === "daily_spend") Object.assign(c, { fxRate: 1.37, fxDate: "2026-11-27" });
    const v = await ready(getRoutesView(A, { tripId }, NOW));
    expect(v.routes[0]!.fx).toEqual([{ rate: 1.37, date: "2026-11-27" }]);
  });

  it("flags a city whose stored price is past its expiry instead of hiding it", async () => {
    const { A, db, tripId, seoul } = await world();
    for (const c of db.data(tripId).cityCosts) if (c.destinationId === seoul && c.category === "lodging") c.expiresAt = "2026-11-30T00:00:00Z";
    const v = await ready(getRoutesView(A, { tripId }, NOW));
    const withSeoul = v.routes.find((r) => r.stops.some((s) => s.name === "Seoul"));
    expect(withSeoul?.staleCities).toEqual(["Seoul"]);
    expect(v.routes.find((r) => !r.stops.some((s) => s.name === "Seoul"))?.staleCities ?? []).toEqual([]);
  });

  it("names a city with no stored price instead of showing zero", async () => {
    const { A, db, tripId, osaka } = await world();
    db.data(tripId).cityCosts = db.data(tripId).cityCosts.filter((c) => !(c.destinationId === osaka && c.category === "daily_spend"));
    const view = await getRoutesView(A, { tripId }, NOW);
    expect(view.availability).toEqual({ state: "missing_prices", gaps: [{ cityId: osaka, name: "Osaka", categories: ["daily_spend"] }] });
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

// Seam 3: the payloads the v11 Routes and Lab pages read, built from a seeded trip.
describe("v11 Routes and Lab payloads", () => {
  async function payloads(who: "A" | "B" | "C" = "B", still: string[] = []) {
    const w = await world();
    const store = w[who];
    const wv = await getTripWorkspaceView(store, { tripId: w.tripId });
    const live = buildLiveTrip(wv, [], "Viewer").live;
    const view = await getRoutesView(store, { tripId: w.tripId }, NOW);
    return { ...w, store, live, view, routes: buildLiveRoutes(view, live, still) };
  }

  it("carries real cities, the cost split, ranges and source labels", async () => {
    const { routes, live, osaka } = await payloads();
    expect(routes.state).toBe("ready");
    const first = routes.routes[0]!;
    expect(first.n).toBe(1);
    expect(first.stops.map((s) => s.name)).toContain("Tokyo");
    // Stops carry the page's own city codes, so the map and the cards agree with the trip page.
    for (const s of first.stops) expect(live.cities[s.code]?.destId).toBe(s.destId);
    expect(first.parts.map((p) => p.key)).toEqual(["flights", "legs", "lodging", "daily"]);
    expect(first.parts.reduce((n, p) => n + p.minor, 0)).toBe(first.priceMinor);
    expect(first.price).toMatch(/^(US)?\$[\d,]+ per person$/);
    // Typical leads; Low and High come from the server and bracket it.
    expect(first.priceTiers).not.toBeNull();
    expect(first.priceTiers!.typical).toBe(first.price.replace(" per person", ""));
    expect(first.parts[0]!.tiers).toBeNull();
    const lodgingTiers = first.parts.find((p) => p.key === "lodging")!.tiers;
    expect(lodgingTiers).not.toBeNull();
    expect(lodgingTiers!.typical).toBe(first.parts.find((p) => p.key === "lodging")!.text);
    const byKey = Object.fromEntries(first.parts.map((p) => [p.key, p]));
    expect(byKey.lodging!.source).toBe("Saved quote");
    expect(byKey.daily!.source).toBe("Estimate");
    expect(byKey.lodging!.tiers).not.toBeNull();
    expect(first.legs.every((l) => l.fromId && l.toId && l.minutes > 0)).toBe(true);
    expect(osaka).toBeTruthy();
    expect(headlineCost(routes)?.price).toBe(first.price);
  });

  it("states the rate and date of a converted price", async () => {
    const w = await world();
    for (const c of w.db.data(w.tripId).cityCosts) if (c.category === "daily_spend") Object.assign(c, { fxRate: 1.37, fxDate: "2026-11-27" });
    const live = buildLiveTrip(await getTripWorkspaceView(w.B, { tripId: w.tripId }), [], "B").live;
    const routes = buildLiveRoutes(await getRoutesView(w.B, { tripId: w.tripId }, NOW), live, []);
    expect(routes.routes[0]!.fx).toEqual(["Converted at 1.37 on Nov 27"]);
  });

  it("shows only the viewer's own budget fit and never another member's amount or band", async () => {
    const w = await world();
    await setOwnBudgetAmount(w.A, { tripId: w.tripId, amountMinor: 123_457_00 });
    await setOwnBudgetAmount(w.C, { tripId: w.tripId, amountMinor: 76_543_21 });
    await setOwnBudgetAmount(w.B, { tripId: w.tripId, amountMinor: 1_000_00 });
    const live = buildLiveTrip(await getTripWorkspaceView(w.B, { tripId: w.tripId }), [], "B").live;
    const view = await getRoutesView(w.B, { tripId: w.tripId }, NOW);
    const routes = buildLiveRoutes(view, live, []);
    const lab = buildLiveLab(await getLabView(w.B, { tripId: w.tripId }, routes.routes[0]!.id, NOW), live, 1, routes.routes.length, []);
    const first = routes.routes[0]!;
    const out = await applyLabAsk(w.B, { tripId: w.tripId, routeId: first.id, stops: first.stops.map((s) => ({ cityId: s.destId, nights: s.nights })), edits: lab.suggestions[0]!.edits }, NOW);
    const outcome = buildLiveLabOutcome(out, live, 1, "USD");
    expect(first.budget?.over).toBe(true);
    expect(first.budget?.text).toMatch(/^Above your budget by about (US)?\$/);
    for (const payload of [routes, lab, outcome]) {
      const text = JSON.stringify(payload);
      for (const secret of ["12345700", "123457", "7654321", "76543", "under_2k", "4k_plus", "2k_3k"]) expect(text).not.toContain(secret);
    }
    // Everyone else gets no fit at all, not a fit against someone else's number.
    const other = buildLiveRoutes(await getRoutesView(w.C, { tripId: w.tripId }, NOW), live, []);
    expect(other.routes[0]!.budget?.text ?? "").not.toContain("1,000");
  });

  it("says it is pricing, with progress and no gaps, while a run goes, and keeps routes it already has", async () => {
    const w = await world();
    const live = buildLiveTrip(await getTripWorkspaceView(w.A, { tripId: w.tripId }), [], "A").live;
    const pricing = { running: true, cities: [{ name: "Tokyo", state: "priced" as const }, { name: "Osaka", state: "pending" as const }], flights: "pending" as const };
    const ready = buildLiveRoutes(await getRoutesView(w.A, { tripId: w.tripId }, NOW), live, [], null, pricing);
    expect(ready.state).toBe("ready");
    expect(ready.routes.length).toBeGreaterThan(0);
    expect(ready).toMatchObject({ running: true, flightsPending: true });
    w.db.data(w.tripId).cityCosts = w.db.data(w.tripId).cityCosts.filter((c) => !(c.destinationId === w.osaka && c.category === "lodging"));
    const missing = buildLiveRoutes(await getRoutesView(w.A, { tripId: w.tripId }, NOW), live, ["Osaka"], null, pricing);
    expect(missing).toMatchObject({ state: "missing_prices", running: true, message: "Pricing your trip", gaps: [], notes: [], flightLines: [], routes: [] });
    expect(missing.progress).toEqual(pricing.cities);
    const idle = buildLiveRoutes(await getRoutesView(w.A, { tripId: w.tripId }, NOW), live, [], null, { ...pricing, running: false });
    expect(idle.running).toBe(false);
    expect(idle.message).not.toBe("Pricing your trip");
  });

  it("explains a missing price, a missing flight price and a run still going instead of showing zero", async () => {
    const w = await world();
    const live = buildLiveTrip(await getTripWorkspaceView(w.A, { tripId: w.tripId }), [], "A").live;
    w.db.data(w.tripId).cityCosts = w.db.data(w.tripId).cityCosts.filter((c) => !(c.destinationId === w.osaka && c.category === "lodging"));
    const missing = buildLiveRoutes(await getRoutesView(w.A, { tripId: w.tripId }, NOW), live, ["Osaka"]);
    expect(missing.state).toBe("missing_prices");
    expect(missing.routes).toEqual([]);
    expect(missing.gaps).toEqual([{ name: "Osaka", text: "No lodging price for Osaka" }]);
    expect(missing.stillPricing).toEqual(["Osaka"]);
    expect(missing.message).toMatch(/still coming in/);
    // The last run's account of what it could not price, in plain words and never as a prompt to type a price.
    const run = parseRunGaps({
      status: "partial",
      progress: {
        cities: { [w.osaka]: { lodging: "missing", dailySpend: "missing", notes: [] } },
        flights: { priced: 6, missing: 6, notRun: 0 },
        missing: [{ id: `oj:${w.osaka}>${w.osaka}`, kind: "flights", reason: "no_results", detail: "" }],
      },
    });
    const explained = buildLiveRoutes(await getRoutesView(w.A, { tripId: w.tripId }, NOW), live, [], run);
    expect(explained.notes).toEqual(["Lodging could not be priced for Osaka.", "6 of 12 flight searches returned no price."]);
    expect(explained.flightLines).toEqual(["Flight in to Osaka, home from Osaka"]);
    expect(JSON.stringify(explained)).not.toMatch(/Add a price|href/);
    const none = await world({ prices: false });
    const live2 = buildLiveTrip(await getTripWorkspaceView(none.A, { tripId: none.tripId }), [], "A").live;
    expect(buildLiveRoutes(await getRoutesView(none.A, { tripId: none.tripId }, NOW), live2, []).state).toBe("no_prices");
  });

  it("flags a stale price on the route that uses it", async () => {
    const w = await world();
    for (const c of w.db.data(w.tripId).cityCosts) if (c.destinationId === w.tokyo && c.category === "lodging") c.expiresAt = "2026-11-30T00:00:00Z";
    const live = buildLiveTrip(await getTripWorkspaceView(w.A, { tripId: w.tripId }), [], "A").live;
    const routes = buildLiveRoutes(await getRoutesView(w.A, { tripId: w.tripId }, NOW), live, []);
    expect(routes.routes[0]!.stale).toBe("Tokyo price is out of date");
  });

  it("prices Lab edits on the same stored prices and labels a leg with no quote as an estimate", async () => {
    const w = await world();
    const live = buildLiveTrip(await getTripWorkspaceView(w.A, { tripId: w.tripId }), [], "A").live;
    // Seoul to Osaka and back have no quote, so any route that hops between them needs a distance estimate.
    const quotes = w.db.data(w.tripId).quotes;
    w.db.data(w.tripId).quotes = quotes.filter((q) => !(q.kind === "leg" && [w.osaka, w.seoul].includes(q.fromDestinationId ?? "") && [w.osaka, w.seoul].includes(q.toDestinationId ?? "")));
    const routes = buildLiveRoutes(await getRoutesView(w.A, { tripId: w.tripId }, NOW), live, []);
    const base = routes.routes.find((r) => r.stops.length === 3 && r.stops[1]!.destId !== w.tokyo);
    expect(base).toBeTruthy();
    expect(routes.routes.flatMap((r) => r.legs).some((l) => l.estimated && l.source === "Estimate")).toBe(true);
    const lab = buildLiveLab(await getLabView(w.A, { tripId: w.tripId }, base!.id, NOW), live, 1, routes.routes.length, []);
    expect(lab.state).toBe("ready");
    expect(lab.baseline?.id).toBe(base!.id);
    expect(lab.cities.find((c) => c.destId === w.tokyo)?.required).toBe(true);
    const stops = base!.stops.map((s) => ({ cityId: s.destId, nights: s.nights }));
    const ask = lab.suggestions.find((s) => s.edits[0]?.type === "remove");
    const out = buildLiveLabOutcome(await applyLabAsk(w.A, { tripId: w.tripId, routeId: base!.id, stops, edits: ask!.edits }, NOW), live, 1, "USD");
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.diff.cost).toMatch(/^(Saves|Adds) (US)?\$/);
    expect(out.evaluation.stops.length).toBe(2);
    // The Lab's evaluation is the engine's answer on the same stored prices as the Routes page.
    expect(out.evaluation.parts.map((p) => p.key)).toEqual(["flights", "legs", "lodging", "daily"]);
    expect(out.evaluation.legs.every((l) => (l.estimated ? l.source === "Estimate" : l.source !== "Estimate"))).toBe(true);
  });

  it("serves the demo page untouched unless the server sent a live Lab", () => {
    const html = '<script src="prototype-facts.js"></script>\n<script src="prototype-variant-e.js"></script>\n<script src="lab-mount-e.js"></script>\n<script src="lab.js"></script>';
    const live = swapInLiveLab(html);
    expect(live).toBe('<script src="lab-live.js"></script>');
    expect(html).toContain("prototype-facts.js");
  });
});

describe("saveRoutesAfterRun", () => {
  it("saves the group routes under the input hash so the first open reads them without computing", async () => {
    const { A, tripId } = await world();
    const logs: string[] = [];
    await saveRoutesAfterRun(A, { tripId, requestedBy: null }, NOW, (m) => logs.push(m));
    expect(logs).toEqual([]);
    expect(await A.listScenarios(tripId)).toHaveLength(1);

    const insert = vi.fn(A.insertScenario);
    const view = await ready(getRoutesView({ ...A, insertScenario: insert }, { tripId }, NOW));
    expect(view.routes.length).toBeGreaterThan(0);
    expect(insert).not.toHaveBeenCalled();
  });

  it("saves nothing while a city still lacks a price, and never throws", async () => {
    const { db, A, tripId } = await world();
    db.data(tripId).cityCosts.length = 0;
    await saveRoutesAfterRun(A, { tripId, requestedBy: null }, NOW, () => {});
    expect(await A.listScenarios(tripId)).toHaveLength(0);

    const logs: string[] = [];
    const broken = { ...A, getTrip: async () => { throw new Error("db down"); } };
    await expect(saveRoutesAfterRun(broken as typeof A, { tripId, requestedBy: null }, NOW, (m) => logs.push(m))).resolves.toBeUndefined();
    expect(logs[0]).toMatch(/failed/);
  });

  it("a failed save is logged by the engine path and does not fail the call", async () => {
    const { A, tripId } = await world();
    const failing = { ...A, insertScenario: async () => { throw new Error("SUPABASE_SECRET_KEY missing"); } };
    await expect(saveRoutesAfterRun(failing, { tripId, requestedBy: null }, NOW, () => {})).resolves.toBeUndefined();
  });
});
