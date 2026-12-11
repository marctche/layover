import { readFile } from "node:fs/promises";
import path from "node:path";
import { loadPageExtras } from "./page-extras";
import type { InviteCard } from "./invite-card";

// The v11 mockup files are the pages. This module serves one template as text/html: it points
// relative asset URLs at /v11/, points the mockup's inter-page links at the real routes, and
// injects the live data seam (window.LAYOVER_LIVE) and the URL map (window.LAYOVER_URLS) before
// the first script. Nothing else in the markup is changed.

export type PageName = "home" | "setup" | "trip" | "routes" | "rank" | "lab" | "pricing";

export interface PageUrls {
  home: string;
  setup: string;
  trip: string;
  cities: string;
  rank: string;
  pricing: string;
  routes: string;
  /** Ends in "route=" so the page script can append a route number. */
  lab: string;
}

export function urlsFor(tripId?: string): PageUrls {
  const trip = tripId ? `/trips/${encodeURIComponent(tripId)}` : "/trips";
  return {
    home: "/trips",
    setup: "/trips/new",
    trip,
    cities: `${trip}#cities`,
    rank: `${trip}/rank`,
    pricing: `${trip}/pricing`,
    routes: `${trip}/routes`,
    lab: `${trip}/lab?route=`,
  };
}

const templates = new Map<PageName, string>();

async function template(name: PageName): Promise<string> {
  const hit = templates.get(name);
  if (hit) return hit;
  const html = await readFile(path.join(process.cwd(), "src", "ui", "v11", `${name}.html`), "utf8");
  templates.set(name, html);
  return html;
}

/** JSON that is safe inside an inline script element. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

const ASSET = /(href|src)="((?:\.\.\/pr-b-v2\/|vendor\/|shared\/)?[A-Za-z0-9_.-]+\.(?:css|js))"/g;

export function rewriteAssets(html: string): string {
  return html.replace(ASSET, (_m, attr: string, url: string) => `${attr}="/v11/${url.replace(/^\.\.\//, "")}"`);
}

export function rewriteLinks(html: string, urls: PageUrls): string {
  return html
    .replace(/href="trip\.html#cities"/g, `href="${urls.cities}"`)
    .replace(/href="trip\.html"/g, `href="${urls.trip}"`)
    .replace(/href="rank\.html"/g, `href="${urls.rank}"`)
    .replace(/href="routes\.html"/g, `href="${urls.routes}"`)
    .replace(/href="home\.html"/g, `href="${urls.home}"`)
    .replace(/href="setup\.html"/g, `href="${urls.setup}"`)
    .replace(/href="lab\.html\?route=(\d+)"/g, (_m, n: string) => `href="${urls.lab}${n}"`);
}

export interface RenderOptions {
  urls: PageUrls;
  /** Becomes window.LAYOVER_LIVE. Never put another member's budget amount in here. */
  live: unknown;
  title?: string;
  /** Use the full flag set (the mockup's own trimmed set only has five flags). */
  allFlags?: boolean;
}

/**
 * The Lab runs on real prices when the server sends `live.lab`: the demo scripts (which compute from
 * the mockup's own tables) give way to one script that asks the server. Without it the page is the
 * demo, byte for byte.
 */
export function swapInLiveLab(html: string): string {
  const drop = (file: string) => (h: string) => h.replace(new RegExp(`<script src="${file.replace(".", "\\.")}"></script>\\n?`), "");
  return ["prototype-facts.js", "prototype-variant-e.js", "lab-mount-e.js"]
    .reduce((h, f) => drop(f)(h), html)
    .replace('<script src="lab.js"></script>', '<script src="lab-live.js"></script>');
}

/** The Invite button in the nav: only for a viewer the server lets invite. The route enforces it again. */
export function inviteMarkup(card: InviteCard | null): { data: string; script: string } {
  return card ? { data: `window.LAYOVER_INVITE=${scriptJson(card)};`, script: `<script src="/v11/invite-nav.js"></script>\n` } : { data: "", script: "" };
}

/** Sets the page title. The title is user data (a trip name), so it goes in through a replacer function: a string would expand `$'` and `$&`. */
export function withTitle(html: string, title: string): string {
  const text = `<title>${title.replace(/[<>&]/g, "")}, Layover</title>`;
  return html.replace(/<title>[\s\S]*?<\/title>/, () => text);
}

export async function renderPage(name: PageName, opts: RenderOptions): Promise<Response> {
  let html = await template(name);
  if (name === "lab" && typeof opts.live === "object" && opts.live !== null && "lab" in opts.live) html = swapInLiveLab(html);
  if (opts.allFlags) html = html.replace('src="vendor/flags-lite.js"', 'src="../pr-b-v2/flags-data.js"');
  html = rewriteLinks(rewriteAssets(html), opts.urls);
  if (opts.title) html = withTitle(html, opts.title);
  // Trip pages also carry the viewer's price alerts (the bell) and the refresh panel.
  const tripId = /^\/trips\/([^/#?]+)$/.exec(opts.urls.trip)?.[1];
  const extras = tripId && name !== "pricing" && name !== "setup" ? await loadPageExtras(decodeURIComponent(tripId)) : null;
  const more = extras ? `window.LAYOVER_ALERTS=${scriptJson(extras.alerts)};window.LAYOVER_PRICING=${scriptJson(extras.panel)};` : "";
  const invite = inviteMarkup(extras?.invite ?? null);
  const seam = `<script>window.LAYOVER_URLS=${scriptJson(opts.urls)};window.LAYOVER_LIVE=${scriptJson(opts.live)};${more}${invite.data}</script>\n`;
  const at = html.search(/<script src=/);
  html = at < 0 ? html.replace("</body>", () => `${seam}</body>`) : html.slice(0, at) + seam + html.slice(at);
  // The bell and the refresh panel load last, after the page's own scripts have wired their parts.
  if (extras) html = html.replace("</body>", `<script src="/v11/price-alerts.js"></script>\n${invite.script}</body>`);
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" },
  });
}
