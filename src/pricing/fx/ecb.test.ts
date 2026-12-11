import { describe, expect, it } from "vitest";
import { money } from "@/domain/money/money";
import { createFxProvider, FxError, type FxCache, type FxTable } from "./ecb";

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
<Cube><Cube time='2026-12-09'>
<Cube currency='USD' rate='1.2500'/>
<Cube currency='CAD' rate='1.5000'/>
<Cube currency='JPY' rate='150.00'/>
</Cube></Cube></gesmes:Envelope>`;

function memoryCache(): FxCache & { store: Map<string, FxTable> } {
  const store = new Map<string, FxTable>();
  return { store, get: async (d) => store.get(d) ?? null, put: async (d, t) => void store.set(d, t) };
}

function fakeFetch(body = XML, status = 200) {
  const calls: string[] = [];
  const fn = async (url: string) => {
    calls.push(url);
    return { ok: status === 200, status, text: async () => body };
  };
  return Object.assign(fn, { calls });
}

const now = () => new Date("2026-12-10T09:00:00Z");

describe("fx provider", () => {
  it("converts via EUR and returns the rate and the rate date", async () => {
    const fx = createFxProvider({ fetch: fakeFetch(), cache: memoryCache(), now });
    // 100.00 USD -> CAD: 1.5 / 1.25 = 1.2
    const r = await fx.convert(money(10_000, "USD"), "CAD");
    expect(r.money).toEqual({ amountMinor: 12_000, currency: "CAD" });
    expect(r.rate).toBeCloseTo(1.2, 10);
    expect(r.rateDate).toBe("2026-12-09");
    expect(r.from).toBe("USD");
  });

  it("handles minor unit differences (JPY has none)", async () => {
    const fx = createFxProvider({ fetch: fakeFetch(), cache: memoryCache(), now });
    // 15000 JPY = 100 EUR = 125.00 USD
    const r = await fx.convert(money(15_000, "JPY"), "USD");
    expect(r.money).toEqual({ amountMinor: 12_500, currency: "USD" });
  });

  it("treats EUR as the base and same currency as rate 1", async () => {
    const fx = createFxProvider({ fetch: fakeFetch(), cache: memoryCache(), now });
    const e = await fx.convert(money(1000, "EUR"), "USD");
    expect(e.money.amountMinor).toBe(1250);
    const same = await fx.convert(money(1000, "CAD"), "CAD");
    expect(same.rate).toBe(1);
    expect(same.money).toEqual({ amountMinor: 1000, currency: "CAD" });
  });

  it("fetches once per day and serves later calls from the cache", async () => {
    const f = fakeFetch();
    const cache = memoryCache();
    const fx = createFxProvider({ fetch: f, cache, now });
    await fx.convert(money(100, "USD"), "CAD");
    await fx.convert(money(100, "CAD"), "USD");
    expect(f.calls).toHaveLength(1);
    expect(cache.store.has("2026-12-10")).toBe(true);
    const fx2 = createFxProvider({ fetch: f, cache, now });
    await fx2.convert(money(100, "USD"), "CAD");
    expect(f.calls).toHaveLength(1);
  });

  it("refetches on a new day", async () => {
    const f = fakeFetch();
    const cache = memoryCache();
    await createFxProvider({ fetch: f, cache, now }).convert(money(1, "USD"), "CAD");
    await createFxProvider({ fetch: f, cache, now: () => new Date("2026-12-11T09:00:00Z") }).convert(money(1, "USD"), "CAD");
    expect(f.calls).toHaveLength(2);
  });

  it("throws FxError for an unknown currency", async () => {
    const fx = createFxProvider({ fetch: fakeFetch(), cache: memoryCache(), now });
    await expect(fx.convert(money(100, "XYZ"), "CAD")).rejects.toBeInstanceOf(FxError);
  });

  it("throws FxError on HTTP failure or an unparseable body, caching nothing", async () => {
    const cache = memoryCache();
    await expect(createFxProvider({ fetch: fakeFetch("", 500), cache, now }).convert(money(1, "USD"), "CAD")).rejects.toBeInstanceOf(FxError);
    await expect(createFxProvider({ fetch: fakeFetch("<nope/>"), cache, now }).convert(money(1, "USD"), "CAD")).rejects.toBeInstanceOf(FxError);
    expect(cache.store.size).toBe(0);
  });
});
