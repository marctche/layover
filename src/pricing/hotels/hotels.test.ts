import { describe, expect, it } from "vitest";
import { THIN_BELOW, buildHotelParams, percentile, priceCityHotels } from "./hotels";

const q = { cityId: "tyo", query: "Hotels in Tokyo", checkIn: "2026-12-20", checkOut: "2026-12-24", currency: "USD" };

const response = (rates: number[], extra: object = {}) =>
  JSON.stringify({
    search_metadata: { google_hotels_url: "https://www.google.com/travel/search?q=tokyo" },
    search_parameters: { currency: "USD" },
    properties: rates.map((r, i) => ({ name: `H${i}`, rate_per_night: { extracted_lowest: r } })),
    ...extra,
  });
const fake = (text: string) => {
  const calls: Record<string, string>[] = [];
  return { calls, search: async (p: Record<string, string>) => (calls.push(p), { text, fetchedAt: "2026-12-10T00:00:00.000Z" }) };
};

describe("percentile", () => {
  it("interpolates between ranks", () => {
    expect(percentile([10, 20, 30, 40, 50], 0.5)).toBe(30);
    expect(percentile([10, 20, 30, 40, 50], 0.25)).toBe(20);
    expect(percentile([10, 20, 30, 40, 50], 0.75)).toBe(40);
    expect(percentile([100, 200], 0.25)).toBe(125);
  });
});

describe("priceCityHotels", () => {
  it("builds tiers from percentiles of nightly rates, split two per room", async () => {
    const f = fake(response([300, 100, 500, 200, 400]));
    const r = await priceCityHotels(q, f);
    if (!r.ok) throw new Error("expected ok");
    // sorted 100..500: p25=200, p50=300, p75=400 per room; /2 per person; cents.
    expect(r.perPersonPerNight.budget).toEqual({ amountMinor: 10000, currency: "USD" });
    expect(r.perPersonPerNight.mid).toEqual({ amountMinor: 15000, currency: "USD" });
    expect(r.perPersonPerNight.comfort).toEqual({ amountMinor: 20000, currency: "USD" });
    expect(r.rateCount).toBe(5);
    expect(r.thin).toBe(false);
    expect(r.url).toBe("https://www.google.com/travel/search?q=tokyo");
    expect(r.checkIn).toBe("2026-12-20");
  });

  it("marks fewer than five rates as thin", async () => {
    const r = await priceCityHotels(q, fake(response([100, 200, 300, 400])));
    expect(THIN_BELOW).toBe(5);
    expect(r.ok && r.thin).toBe(true);
  });

  it("sends the trip currency, dates and two adults, one search per city", async () => {
    const f = fake(response([100]));
    await priceCityHotels(q, f);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toMatchObject({ engine: "google_hotels", currency: "USD", check_in_date: "2026-12-20", check_out_date: "2026-12-24", adults: "2" });
    expect(buildHotelParams({ ...q, currency: "JPY" }).currency).toBe("JPY");
  });

  it("uses whole units for zero-decimal currencies", async () => {
    const r = await priceCityHotels({ ...q, currency: "JPY" }, fake(response([20000], { search_parameters: { currency: "JPY" } })));
    expect(r.ok && r.perPersonPerNight.mid).toEqual({ amountMinor: 10000, currency: "JPY" });
  });

  it("ignores properties without a usable rate and reports no_rates when none remain", async () => {
    const text = JSON.stringify({ properties: [{ name: "x" }, { rate_per_night: { extracted_lowest: 0 } }] });
    const r = await priceCityHotels(q, fake(text));
    expect(r).toMatchObject({ ok: false, reason: "no_rates" });
  });

  it("rejects a currency mismatch, provider errors, bad JSON and thrown searches", async () => {
    expect(await priceCityHotels(q, fake(response([100], { search_parameters: { currency: "CAD" } })))).toMatchObject({ ok: false, reason: "bad_response" });
    expect(await priceCityHotels(q, fake(JSON.stringify({ error: "Out of searches" })))).toMatchObject({ ok: false, reason: "provider_error" });
    expect(await priceCityHotels(q, fake("not json"))).toMatchObject({ ok: false, reason: "bad_response" });
    expect(await priceCityHotels(q, { search: async () => { throw new Error("boom"); } })).toMatchObject({ ok: false, reason: "provider_error" });
  });
});
