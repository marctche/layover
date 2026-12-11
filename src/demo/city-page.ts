import { scriptJson } from "@/ui/v11/page";
import { buildCityModel } from "./city";
import { DEMO_URLS } from "./live";
import { DEMO_COOKIE } from "./state";
import { loadDemo } from "./page";
import { DEMO_TRIP_NAME, MEMBERS } from "./fixture";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function renderCityPage(code: string): Promise<Response | null> {
  const { state, payload } = await loadDemo();
  const model = buildCityModel(code, state, payload);
  if (!model) return null;
  const viewer = MEMBERS.find((m) => m.id === state.who)!;
  const demo = { who: state.who, members: MEMBERS.map((m) => ({ id: m.id, name: m.name, coordinator: m.coordinator })), stage: payload.trip.stage, order: [], cookie: DEMO_COOKIE, state, proposals: [] };
  const alerts = [{ ids: ["demo-alert-1"], text: "Hong Kong lodging fell by about $12 a night. Demo price.", when: "Dec 10", unread: true }];
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(model.city.name)}, ${esc(DEMO_TRIP_NAME)}, Layover</title>
<link rel="stylesheet" href="/v11/trip.css">
<link rel="stylesheet" href="/v11/demo-city.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="nav" id="nav">
  <nav class="nav__bar" aria-label="Trip">
    <a class="nav__mark" href="${DEMO_URLS.home}">Layover</a>
    <span class="nav__sep" aria-hidden="true"></span>
    <button class="nav__trip" type="button" id="trip-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="trip-menu">
      <span>${esc(DEMO_TRIP_NAME)}</span><svg class="i" data-i="chevrons" aria-hidden="true"></svg><span class="sr">, switch trip</span>
    </button>
    <ul class="nav__links">
      <li><a class="nav__link" href="${DEMO_URLS.trip}">Overview</a></li>
      <li><a class="nav__link is-active" href="${DEMO_URLS.cities}" aria-current="page">Cities</a></li>
      <li><a class="nav__link" href="${DEMO_URLS.routes}">Routes</a></li>
    </ul>
    <div class="nav__end">
      <button class="icon-btn" type="button" id="bell-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="bell-pop" aria-label="Notifications">
        <svg class="i" data-i="bell" aria-hidden="true"></svg><span class="icon-btn__dot" aria-hidden="true"></span>
      </button>
      <button class="nav__me" type="button" id="me-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="me-menu" aria-label="Your account, ${esc(viewer.name)}">
        <span class="avatar" style="--h:${viewer.hue}" aria-hidden="true">${esc(viewer.name.charAt(0))}</span>
      </button>
    </div>
  </nav>
</header>
<main id="main" class="page city-page" data-city="${esc(model.city.code)}"></main>
<div class="menu" id="trip-menu" role="menu" aria-label="Switch trip" hidden></div>
<div class="popover" id="bell-pop" role="dialog" aria-labelledby="bell-h" hidden>
  <div class="popover__head"><h2 id="bell-h">Notifications</h2><button class="btn btn--ghost btn--xs" type="button" id="mark-read">Mark all as read</button></div>
  <ul class="notes" id="notes"></ul>
</div>
<div class="menu" id="me-menu" role="menu" aria-label="Your account" hidden>
  <div class="menu__label" role="presentation"><span class="menu__strong">${esc(viewer.name)}</span><span>${viewer.coordinator ? "Coordinator" : "Member"} of ${esc(DEMO_TRIP_NAME)}</span></div>
</div>
<div class="tooltip" id="tip" role="tooltip" hidden></div>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script>window.LAYOVER_URLS=${scriptJson(DEMO_URLS)};window.LAYOVER_LIVE=${scriptJson({ trip: payload.trip })};window.LAYOVER_DEMO=${scriptJson(demo)};window.LAYOVER_ALERTS=${scriptJson(alerts)};window.LAYOVER_CITY=${scriptJson(model)};</script>
<script src="/v11/vendor/d3-array.min.js"></script>
<script src="/v11/vendor/d3-geo.min.js"></script>
<script src="/v11/vendor/topojson-client.min.js"></script>
<script src="/v11/vendor/world-data.js"></script>
<script src="/v11/pr-b-v2/flags-data.js"></script>
<script src="/v11/shared/trip-data.js"></script>
<script src="/v11/shared/map.js"></script>
<script src="/v11/shared/chrome.js"></script>
<script src="/v11/demo.js"></script>
<script src="/v11/demo-city.js"></script>
</body>
</html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
}
