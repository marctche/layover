import { describe, expect, it } from "vitest";
import { computeDemoRoutes } from "./engine";
import { demoLabOutcome, demoLabView, interpretAsk } from "./lab";
import { buildDemoPayload } from "./live";
import { defaultState, parseState, serializeState, stageOf, waitingOn, type DemoState } from "./state";

const ranked = (board: NonNullable<DemoState["boards"]["sam"]>): DemoState => ({ ...defaultState(), boards: { ...defaultState().boards, sam: board } });
const A = { loveIt: ["beijing", "seoul"], sure: ["shenzhen"], pass: ["chongqing"] };
const B = { loveIt: ["chongqing", "shenzhen"], sure: ["beijing"], pass: ["seoul"] };

describe("demo fixture", () => {
  it("starts with only Sam left to rank, and routes wait", () => {
    const s = defaultState();
    expect(waitingOn(s)).toEqual(["sam"]);
    expect(stageOf(s)).toBe("rank_cities");
    expect(computeDemoRoutes(s, "sam").availability.state).toBe("waiting");
  });

  it("round-trips through the cookie and survives garbage", () => {
    const s = ranked(A);
    expect(parseState(serializeState(s)).boards.sam).toEqual(A);
    expect(parseState("%7Bnot json").who).toBe("sam");
  });

  it("runs the real engine once everyone ranked, and different rankings give different routes", () => {
    const a = computeDemoRoutes(ranked(A), "sam");
    const b = computeDemoRoutes(ranked(B), "sam");
    expect(a.availability.state).toBe("ready");
    if (a.availability.state !== "ready" || b.availability.state !== "ready") throw new Error("not ready");
    expect(a.availability.routes.length).toBeGreaterThanOrEqual(2);
    expect(a.availability.routes[0]!.stops.map((x) => x.nights)).not.toEqual(b.availability.routes[0]!.stops.map((x) => x.nights));
    for (const r of a.availability.routes) {
      const hk = r.stops.find((x) => x.cityId === "hong-kong")!;
      expect(hk.checkIn <= "2027-04-23" && "2027-04-23" < hk.checkOut).toBe(true);
      expect(r.cost.total).toBe(r.cost.international + r.cost.intercity + r.cost.lodging + r.cost.daily);
    }
  });

  it("shows only the viewer's own budget fit", () => {
    const p = buildDemoPayload(ranked(A), "sam");
    expect(JSON.stringify(p)).not.toMatch(/(^|[^0-9])(6800|7500|680000|750000)([^0-9]|$)|"ceiling"/);
    expect(p.trip.people.find((x) => x.id === "alex")!.band).toBe("4k_plus");
    expect(p.trip.people.find((x) => x.id === "sam")!.band).toBeNull();
  });
});

describe("demo lab", () => {
  const s = ranked(A);
  const view = demoLabView(s, "sam", 1, "member");
  const base = view.baseline!;
  const stops = base.stops.map((x) => ({ cityId: x.destId, nights: x.nights }));

  it("offers chips that all reprice", () => {
    expect(view.suggestions.length).toBeGreaterThan(0);
    for (const chip of view.suggestions) {
      const out = demoLabOutcome(s, "sam", { routeId: base.id, routeN: 1, stops, edits: chip.edits });
      expect(out.ok).toBe(true);
    }
  });

  it("refuses to drop the fixed event city with a reason", () => {
    const out = demoLabOutcome(s, "sam", { routeId: base.id, routeN: 1, stops, text: "drop Hong Kong" });
    expect(out.ok).toBe(false);
  });

  it("answers free text it cannot read with a hint, no key needed", () => {
    expect(demoLabOutcome(s, "sam", { routeId: base.id, routeN: 1, stops, text: "make it fun" })).toEqual({ ok: false, reasons: ["Try one of the suggestions below."] });
    expect(interpretAsk("drop Seoul", stops)).toEqual([{ type: "remove", cityId: "seoul" }]);
  });
});
