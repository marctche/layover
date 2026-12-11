import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ServiceError } from "@/server";
import { resolveCatalogId } from "./catalog";
import { buildLiveRank, buildLiveTrip, needsRankFirst, rankIsOpen } from "./live";
import { inviteMarkup, rewriteAssets, rewriteLinks, scriptJson, urlsFor, withTitle } from "./page";

describe("page rewriting", () => {
  it("points mockup asset paths at /v11 and leaves absolute urls alone", () => {
    const html = '<link href="https://fonts.googleapis.com/x.css"><link rel="stylesheet" href="trip.css"><script src="shared/map.js"></script><script src="../pr-b-v2/ui.js"></script><script src="vendor/d3-geo.min.js"></script>';
    const out = rewriteAssets(html);
    expect(out).toContain('href="/v11/trip.css"');
    expect(out).toContain('src="/v11/shared/map.js"');
    expect(out).toContain('src="/v11/pr-b-v2/ui.js"');
    expect(out).toContain('src="/v11/vendor/d3-geo.min.js"');
    expect(out).toContain('href="https://fonts.googleapis.com/x.css"');
  });

  it("points inter-page links at the trip's routes", () => {
    const urls = urlsFor("abc");
    const out = rewriteLinks('<a href="trip.html#cities"></a><a href="trip.html"></a><a href="rank.html"></a><a href="routes.html"></a><a href="home.html"></a><a href="setup.html"></a><a href="lab.html?route=2"></a>', urls);
    expect(out).toBe('<a href="/trips/abc#cities"></a><a href="/trips/abc"></a><a href="/trips/abc/rank"></a><a href="/trips/abc/routes"></a><a href="/trips"></a><a href="/trips/new"></a><a href="/trips/abc/lab?route=2"></a>');
  });

  it("escapes JSON for an inline script", () => {
    const out = scriptJson({ a: "</script><script>alert(1)</script>", b: " " });
    expect(out).not.toContain("<");
    expect(out).not.toContain(" ");
    expect(JSON.parse(out).a).toBe("</script><script>alert(1)</script>");
  });
});

describe("resolveCatalogId", () => {
  it("finds a city inside its country and rejects one from another country", () => {
    expect(resolveCatalogId("JP", "Tokyo")).toMatch(/^\d+$/);
    expect(() => resolveCatalogId("KR", "Tokyo")).toThrow(ServiceError);
    expect(() => resolveCatalogId("ZZ", "Tokyo")).toThrow(ServiceError);
  });
  it("drops the page's duplicate-name suffix", () => {
    expect(resolveCatalogId("JP", "Tokyo (JP)")).toBe(resolveCatalogId("JP", "Tokyo"));
  });
});

describe("buildLiveTrip", () => {
  const member = (userId: string, name: string, role: "coordinator" | "member") => ({ userId, name, initials: name[0]!, role, band: "mid" as never });
  const view = {
    trip: { id: "t", name: "Trip", startDate: "2027-04-06", endDate: "2027-04-24", status: "planning", groupTargetMinor: null, baseCurrency: "CAD", stage: "rank_cities" },
    viewerId: "u1", viewerRole: "member", stage: "rank_cities", stageLabel: "Suggest and rank", departureAirport: "YOW", nights: 18,
    members: [member("u0", "Maya", "coordinator"), member("u1", "Jin", "member")],
    myBudget: { tripId: "t", band: "mid", ceilingMinor: 275000, currency: "CAD", flexibilityMinor: null },
    countries: [{ code: "JP", name: "Japan", status: "accepted", suggestedByName: "", cities: [{
      id: "d1", name: "Tokyo, Japan", countryCode: "JP", status: "accepted", lat: 35.69, lng: 139.69, suggestedBy: "u0", suggestedByName: "Maya", mustVisit: true, pinned: true,
      fixedEvents: [], counts: { love_it: 1, sure: 0, pass: 0 }, responders: [{ userId: "u0", initials: "M", name: "Maya", zone: "love_it" }], myZone: null, myRank: null,
    }] }],
    nextSteps: [], readyForRoutes: false, waitingOn: [], notifications: [], pendingRequests: [], fixedEvents: [], dayItems: [], routeLines: [],
  } as never;

  it("maps the read model into the mockup's shapes", () => {
    const { live } = buildLiveTrip(view, [], "Jin");
    expect(live.order).toHaveLength(1);
    const c = live.cities[live.order[0]!]!;
    expect(c.name).toBe("Tokyo");
    expect(c.state).toBe("must");
    expect(c.answers).toEqual({ u0: "love" });
    expect(live.people.find((p) => p.coordinator)?.name).toBe("Maya");
    expect(live.countries[0]).toMatchObject({ cc: "JP", num: 392 });
  });

  it("never includes a budget amount, the viewer's own or anyone else's", () => {
    const { live } = buildLiveTrip(view, [], "Jin");
    expect(JSON.stringify(live)).not.toContain("275000");
    expect(live.people.find((p) => p.id === "u1")?.band).toBeNull();
  });
});

const rankView = (() => {
  const card = (id: string, name: string, over: Record<string, unknown> = {}) => ({
    id, name: `${name}, Japan`, countryCode: "JP", status: "accepted", lat: 1, lng: 1, suggestedBy: "u0", suggestedByName: "Maya",
    mustVisit: false, pinned: false, fixedEvents: [], counts: { love_it: 0, sure: 0, pass: 0 }, responders: [], myZone: null, myRank: null, ...over,
  });
  const member = (userId: string, name: string, role: "coordinator" | "member") => ({ userId, name, initials: name[0]!, role, band: "mid" as never });
  const view = {
    trip: { id: "t", name: "Trip", startDate: "2027-04-06", endDate: "2027-04-24", status: "planning", groupTargetMinor: null, baseCurrency: "CAD", stage: "rank_cities" },
    viewerId: "u1", viewerRole: "member", stage: "rank_cities", stageLabel: "Rank cities", departureAirport: "YOW", nights: 18,
    members: [member("u0", "Maya", "coordinator"), member("u1", "Jin", "member")],
    myBudget: { ceilingMinor: 275000 },
    countries: [{ code: "JP", name: "Japan", status: "accepted", suggestedByName: "", cities: [
      card("d1", "Tokyo", { mustVisit: true, pinned: true, myZone: "love_it" }),
      card("d2", "Osaka", { myZone: "love_it", myRank: 1 }),
      card("d3", "Kyoto", { myZone: "love_it", myRank: 0 }),
      card("d4", "Nara", { myZone: "pass", myRank: 0 }),
      card("d5", "Sapporo", { myZone: "sure" }),
      card("d6", "Hakone", { status: "suggested" }),
      card("d7", "Uji"),
    ] }],
    nextSteps: [], readyForRoutes: false, waitingOn: ["Maya"], notifications: [], pendingRequests: [], fixedEvents: [], dayItems: [], routeLines: [],
  } as never;
  return view;
})();

describe("buildLiveRank", () => {
  const view = rankView;

  it("builds the viewer's board from real cities, in saved order, with pinned cities apart", () => {
    const { live } = buildLiveTrip(view, [], "Jin");
    const rank = buildLiveRank(view, live);
    const name = (code: string) => live.cities[code]!.name;
    expect(rank.pinned.map(name)).toEqual(["Tokyo"]);
    expect(rank.board.love.map(name)).toEqual(["Kyoto", "Osaka"]);
    expect(rank.board.sure.map(name)).toEqual(["Sapporo"]);
    expect(rank.board.pass.map(name)).toEqual(["Nara"]);
    // A city the viewer never answered is unplaced, not silently filed under Sure.
    expect(rank.unplaced.map(name)).toEqual(["Uji"]);
    const all = [...rank.board.love, ...rank.board.sure, ...rank.board.pass, ...rank.pinned];
    expect(all.map(name)).not.toContain("Hakone");
    expect(rank.open).toBe(true);
    expect(rank.waitingOn).toEqual(["Maya"]);
    expect(rank.isCoordinator).toBe(false);
  });

  it("is read-only for the coordinator, who never ranks", () => {
    const asCoordinator = { ...(view as object), viewerRole: "coordinator", viewerId: "u0", voters: [{ name: "Jin", ranked: false }] } as never;
    const { live } = buildLiveTrip(asCoordinator, [], "Maya");
    const rank = buildLiveRank(asCoordinator, live);
    expect(rank.open).toBe(false);
    expect(rank.isCoordinator).toBe(true);
    expect(rank.voters).toEqual([{ name: "Jin", ranked: false }]);
  });

  it("is closed when voting is off and carries no budget amount", () => {
    const early = { ...(view as object), stage: "compare_routes" } as never;
    const { live } = buildLiveTrip(early, [], "Jin");
    const rank = buildLiveRank(early, live);
    expect(rank.open).toBe(false);
    expect(JSON.stringify(rank)).not.toContain("275000");
  });
});

describe("demo mode on the rank page", () => {
  // Runs the real trip-data.js with and without the server's seam, as the browser would.
  const load = (live?: unknown) => {
    const src = readFileSync(join(process.cwd(), "public/v11/shared/trip-data.js"), "utf8");
    const win: Record<string, unknown> = live === undefined ? {} : { LAYOVER_LIVE: live };
    new Function("window", src)(win);
    return win.TRIP as { isLive: boolean; name: string; cities: Record<string, unknown> };
  };

  it("keeps the demo dataset when the server sends no live trip", () => {
    const trip = load();
    expect(trip.isLive).toBe(false);
    expect(trip.name).toBe("Asia ’27");
    expect(Object.keys(trip.cities)).toContain("TYO");
  });

  it("switches to the live trip once the server sends one", () => {
    const { live } = buildLiveTrip(rankView, [], "Jin");
    const trip = load({ trip: live });
    expect(trip.isLive).toBe(true);
    expect(trip.name).toBe("Trip");
    expect(Object.values(trip.cities).map((c) => (c as { name: string }).name)).toContain("Osaka");
  });
});

describe("page gating", () => {
  it("holds a member who has not ranked back from Routes, but never the coordinator or a ranked member", () => {
    expect(rankIsOpen("rank_cities")).toBe(true);
    expect(rankIsOpen("compare_routes")).toBe(false);
    expect(rankIsOpen("approved")).toBe(false);
    expect(needsRankFirst({ stage: "rank_cities", viewerRanked: false })).toBe(true);
    expect(needsRankFirst({ stage: "rank_cities", viewerRanked: true })).toBe(false);
    expect(needsRankFirst({ stage: "compare_routes", viewerRanked: false })).toBe(false);
  });

  it("leaves Lab open at every stage: its handler has no rank redirect", () => {
    const lab = readFileSync(join(process.cwd(), "src/app/trips/[id]/lab/route.ts"), "utf8");
    expect(lab).not.toContain("redirect(");
    expect(lab).not.toContain("viewerRanked");
    const routes = readFileSync(join(process.cwd(), "src/app/trips/[id]/routes/route.ts"), "utf8");
    expect(routes).toContain("needsRankFirst(view)");
  });
});

describe("invite button in the nav", () => {
  it("is added for a viewer who may invite and absent for everyone else", () => {
    const yes = inviteMarkup({ title: "T</script>", inviter: "Maya", startISO: null, endISO: null, nights: null, countries: [], members: [], airport: null, currency: "CAD" });
    expect(yes.data).toContain("window.LAYOVER_INVITE={");
    expect(yes.data).not.toContain("</script>");
    expect(yes.script).toContain("/v11/invite-nav.js");
    const no = inviteMarkup(null);
    expect(no.data).toBe("");
    expect(no.script).toBe("");
  });
});

describe("trip page escapes member-controlled text", () => {
  const src = readFileSync(join(process.cwd(), "public/v11/trip.js"), "utf8");
  it("escapes display names, trip names and notification text before innerHTML", () => {
    expect(src).toContain("esc(p.name)");
    expect(src).toContain("esc(it.by)");
    expect(src).toContain("esc(t.name)");
    expect(src).toContain("esc(n.text)");
    expect(src).not.toMatch(/crew-mini__name">' \+ p\.name/);
    expect(src).not.toMatch(/'<span>' \+ t\.name/);
    expect(src).not.toMatch(/\+ n\.text \+/);
  });
  it("esc covers angle brackets, quotes and ampersands", () => {
    expect(src).toMatch(/function esc\(s\) \{ return String\(s\)\.replace\(\/\[&<>"'\]\/g/);
  });
});

describe("withTitle", () => {
  it("keeps replacement patterns in a trip name literal", () => {
    const html = "<head><title>x</title></head><body>SECRET</body>";
    expect(withTitle(html, "Trip $' and $`")).toBe("<head><title>Trip $' and $`, Layover</title></head><body>SECRET</body>");
  });
});
