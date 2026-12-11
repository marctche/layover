import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Runs the real shared chrome script with a stub window, as the browser would, to check what the pages say while a pricing run is going.
interface Chrome {
  emptyHTML(r: unknown): string;
  pricingRows(cities: { name: string; state: string }[], flightsPending: boolean): string;
  watchPricing(tripId: string, render?: (view: unknown) => void): void;
  tripIdOfPage(): string;
}

function loadChrome(win: Record<string, unknown> = {}) {
  const src = readFileSync(join(process.cwd(), "public/v11/shared/chrome.js"), "utf8");
  const doc = { querySelector: () => null, querySelectorAll: () => [], addEventListener: () => undefined };
  const w = { LAYOVER_URLS: { trip: "/trips/abc-123" }, ...win };
  new Function("window", "document", src)(w, doc);
  return w as unknown as { LChrome: Chrome } & Record<string, unknown>;
}

const coordinator = { TRIP: { live: { viewerRole: "coordinator" }, coordinatorName: () => "Maya" } };
const base = { state: "no_prices", message: null, notes: [], gaps: [], flightLines: [], details: [], stillPricing: [] };

afterEach(() => vi.useRealTimers());

describe("Routes while a pricing run is going", () => {
  it("says it is pricing, lists each city and the flights, and offers no refresh to anyone", () => {
    const { LChrome } = loadChrome(coordinator);
    const html = LChrome.emptyHTML({ ...base, running: true, message: "Pricing your trip", progress: [{ name: "Paris", state: "priced" }, { name: "Milan", state: "pending" }], flightsPending: true });
    expect(html).toContain("Pricing your trip");
    expect(html).toContain("Paris");
    expect(html).toContain("Milan");
    expect(html).toContain("Flights");
    expect(html).not.toContain("data-refresh-prices");
    expect(html).not.toContain("Ask ");
    expect(html).not.toContain("Refresh");
  });

  it("still offers the coordinator a refresh when no run is going", () => {
    const { LChrome } = loadChrome(coordinator);
    expect(LChrome.emptyHTML({ ...base, running: false })).toContain("data-refresh-prices");
  });

  it("reloads the page when the run ends, so the routes appear by themselves", async () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    const views = [{ state: "running", cities: [{ name: "Paris", state: "pending" }], flights: "pending" }, { state: "done", cities: [], flights: "done" }];
    const fetch = vi.fn(async () => ({ ok: true, json: async () => views.shift() }));
    const win = loadChrome({ location: { reload }, fetch });
    // The script reads fetch as a free global in the browser.
    vi.stubGlobal("fetch", fetch);
    const seen: unknown[] = [];
    win.LChrome.watchPricing(win.LChrome.tripIdOfPage(), (v) => seen.push(v));
    await vi.advanceTimersByTimeAsync(2100);
    expect(fetch).toHaveBeenCalledWith("/api/v11/trips/abc-123/pricing-progress", expect.anything());
    expect(seen).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
