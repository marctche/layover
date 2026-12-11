import { cookies } from "next/headers";
import { bandForAmount } from "@/domain/budget/bands";
import { renderPage, scriptJson, type PageName } from "@/ui/v11/page";
import { buildDemoHome, buildDemoPayload, DEMO_URLS, displayOrder, headlineCost, type DemoPayload } from "./live";
import { DEMO_CURRENCY, DEMO_END, DEMO_START, DEMO_TRIP_ID, DEMO_TRIP_NAME, HOME_CODE, MEMBERS } from "./fixture";
import { demoLabView } from "./lab";
import { DEMO_COOKIE, cityStatus, parseState, shownCities, unplaced, type DemoState } from "./state";

/** The presenter's state, read from the cookie the demo pages write. Missing or broken means the default state. */
export async function readDemoState(): Promise<DemoState> {
  const jar = await cookies();
  return parseState(jar.get(DEMO_COOKIE)?.value);
}

export type DemoPageName = Extract<PageName, "home" | "trip" | "rank" | "routes" | "lab" | "setup" | "pricing">;

/** Proposed cities still waiting on the coordinator, for the Accept and Decline controls. */
export function proposalsOf(state: DemoState) {
  return shownCities(state).filter((c) => cityStatus(state, c) === "suggested").map((c) => ({ id: c.id, code: c.code, name: c.name, by: MEMBERS.find((m) => m.id === c.proposedBy)?.name ?? "" }));
}

/** Everything the page scripts read before they run: the demo's own facts, the seeded alert, the refresh panel and the invite card. */
function seam(state: DemoState, payload: DemoPayload): string {
  const viewer = MEMBERS.find((m) => m.id === state.who)!;
  const demo = {
    who: state.who,
    members: MEMBERS.map((m) => ({ id: m.id, name: m.name, coordinator: m.coordinator })),
    stage: payload.trip.stage,
    order: displayOrder(state),
    cookie: DEMO_COOKIE,
    state,
    proposals: proposalsOf(state),
    members_ranked: MEMBERS.filter((m) => !m.coordinator).map((m) => ({ id: m.id, name: m.name, ranked: unplaced(state, m.id).length === 0 })),
  };
  const alerts = [{ ids: ["demo-alert-1"], text: "Hong Kong lodging fell by about $12 a night. Demo price.", when: "Dec 10", unread: true }];
  const pricing = { lastPricedAt: "2026-12-10T15:00:00.000Z", canRefresh: viewer.coordinator, availableAt: null, running: false, problems: [] as string[] };
  const countries: { code: string; name: string; cities: { name: string; mustVisit: boolean; events: { label: string; date: string }[] }[] }[] = [];
  for (const c of shownCities(state).filter((x) => cityStatus(state, x) === "in")) {
    let g = countries.find((x) => x.code === c.cc);
    if (!g) countries.push((g = { code: c.cc, name: c.country, cities: [] }));
    g.cities.push({ name: c.name, mustVisit: c.pinned && c.id !== "hong-kong", events: c.id === "hong-kong" ? [{ label: "Wedding dinner", date: "2027-04-23" }] : [] });
  }
  const invite = viewer.coordinator
    ? { title: DEMO_TRIP_NAME, inviter: viewer.name, startISO: DEMO_START, endISO: DEMO_END, nights: payload.trip.nights, countries, members: MEMBERS.map((m) => ({ name: m.name, initials: m.name.charAt(0) })), airport: HOME_CODE, currency: DEMO_CURRENCY }
    : null;
  return `<script>window.LAYOVER_DEMO=${scriptJson(demo)};window.LAYOVER_ALERTS=${scriptJson(alerts)};window.LAYOVER_PRICING=${scriptJson(pricing)};${invite ? `window.LAYOVER_INVITE=${scriptJson(invite)};` : ""}</script>\n`;
}

/** Serves a v11 page on the demo trip: the same page and scripts as a live trip, fed from the engine on the fixture. No external requests. */
export async function renderDemoPage(name: DemoPageName, state: DemoState, payload: DemoPayload, extra?: { routeN?: number }): Promise<Response> {
  const viewer = MEMBERS.find((m) => m.id === state.who)!;
  let live: unknown;
  if (name === "trip") live = { trip: payload.trip, pricing: { stillPricing: [], headline: headlineCost(payload.routes) } };
  else if (name === "rank") live = { trip: payload.trip, rank: payload.rank };
  else if (name === "routes") live = { trip: payload.trip, routes: payload.routes };
  else if (name === "lab") live = { trip: payload.trip, lab: { ...demoLabView(state, state.who, extra?.routeN ?? 1, viewer.coordinator ? "coordinator" : "member"), askText: true } };
  else if (name === "home") live = { home: buildDemoHome(state) };
  else if (name === "pricing") live = { tripId: DEMO_TRIP_ID, name: DEMO_TRIP_NAME };
  else live = { viewerName: viewer.name };
  const res = await renderPage(name, { urls: DEMO_URLS, live, title: name === "setup" ? "New trip" : name === "home" ? "Your trips" : DEMO_TRIP_NAME, allFlags: true });
  let html = await res.text();
  // Fonts come from the system: the demo must not call anything outside itself.
  html = html.replace("/v11/pr-b-v2/tokens.css", "/demo/assets/tokens.css").replace(/<link[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>\n?/g, "");
  const at = html.search(/<script src=/);
  const s = seam(state, payload);
  html = at < 0 ? html.replace("</body>", `${s}</body>`) : html.slice(0, at) + s + html.slice(at);
  const tail = name === "setup" || name === "pricing" || name === "home" ? "" : `<script src="/v11/price-alerts.js"></script>\n<script src="/v11/invite-nav.js"></script>\n`;
  html = html.replace("</body>", `${tail}<script src="/v11/demo.js"></script>\n</body>`);
  return new Response(html, { headers: res.headers });
}

export async function loadDemo(): Promise<{ state: DemoState; payload: DemoPayload }> {
  const state = await readDemoState();
  return { state, payload: buildDemoPayload(state, state.who) };
}

export { bandForAmount };
