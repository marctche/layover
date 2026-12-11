import { describe, expect, it } from "vitest";
import { ServiceError } from "@/server";
import { resolveCatalogId } from "./catalog";
import { buildLiveTrip } from "./live";
import { rewriteAssets, rewriteLinks, scriptJson, urlsFor } from "./page";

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
    trip: { id: "t", name: "Trip", startDate: "2027-04-06", endDate: "2027-04-24", status: "planning", groupTargetMinor: null, baseCurrency: "CAD", stage: "suggest_and_rate" },
    viewerId: "u1", viewerRole: "member", stage: "suggest_and_rate", stageLabel: "Suggest and rate", departureAirport: "YOW", nights: 18,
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
