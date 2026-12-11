// PARKED, NOT WIRED. Not imported by app code. See README.md in this folder.
// Renders the city detail page shell. It loads trip.css, city.css and the shared chrome, then city.js draws the
// page from window.LAYOVER_CITY.
//
// TODO(live): this was served by the demo route /demo/cities/[code]. A live version is a route under
// src/app/trips/[id]/cities/[code]/route.ts that builds `model` from the saved route and real quotes, and passes the
// viewer and the page urls from the trip. city.js keeps day plans in memory only and needs proposals.js for the proposal buttons;
// see the TODOs in city.js and proposals.js.
import { scriptJson } from "@/ui/v11/page";
import type { PageUrls } from "@/ui/v11/page";
import type { CityModel } from "./city-sample-data";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export interface CityPageInput {
  model: CityModel;
  tripName: string;
  urls: PageUrls & { cityBase: string };
  viewer: { name: string; hue: number; coordinator: boolean };
  alerts: { ids: string[]; text: string; when: string; unread: boolean }[];
  /** window.LAYOVER_LIVE for the shared chrome (trip, members). */
  live: unknown;
}

export function renderCityPage({ model, tripName, urls, viewer, alerts, live }: CityPageInput): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(model.city.name)}, ${esc(tripName)}, Layover</title>
<link rel="stylesheet" href="/v11/trip.css">
<link rel="stylesheet" href="/v11/city.css">
<link rel="stylesheet" href="/v11/proposals.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="nav" id="nav">
  <nav class="nav__bar" aria-label="Trip">
    <a class="nav__mark" href="${urls.home}">Layover</a>
    <span class="nav__sep" aria-hidden="true"></span>
    <button class="nav__trip" type="button" id="trip-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="trip-menu">
      <span>${esc(tripName)}</span><svg class="i" data-i="chevrons" aria-hidden="true"></svg><span class="sr">, switch trip</span>
    </button>
    <ul class="nav__links">
      <li><a class="nav__link" href="${urls.trip}">Overview</a></li>
      <li><a class="nav__link is-active" href="${urls.cities}" aria-current="page">Cities</a></li>
      <li><a class="nav__link" href="${urls.routes}">Routes</a></li>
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
  <div class="menu__label" role="presentation"><span class="menu__strong">${esc(viewer.name)}</span><span>${viewer.coordinator ? "Coordinator" : "Member"} of ${esc(tripName)}</span></div>
</div>
<div class="tooltip" id="tip" role="tooltip" hidden></div>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script>window.LAYOVER_URLS=${scriptJson(urls)};window.LAYOVER_LIVE=${scriptJson(live)};window.LAYOVER_ALERTS=${scriptJson(alerts)};window.LAYOVER_CITY=${scriptJson(model)};</script>
<script src="/v11/vendor/d3-array.min.js"></script>
<script src="/v11/vendor/d3-geo.min.js"></script>
<script src="/v11/vendor/topojson-client.min.js"></script>
<script src="/v11/vendor/world-data.js"></script>
<script src="/v11/pr-b-v2/flags-data.js"></script>
<script src="/v11/shared/trip-data.js"></script>
<script src="/v11/shared/map.js"></script>
<script src="/v11/shared/chrome.js"></script>
<script src="/v11/proposals.js"></script>
<script src="/v11/city.js"></script>
</body>
</html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
}
