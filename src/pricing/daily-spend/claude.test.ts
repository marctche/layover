import { afterEach, describe, expect, it, vi } from "vitest";
import { createDailySpendProvider, isTimeoutReason, DAILY_SPEND_TIMEOUT_MS, DAILY_SPEND_MODEL, type DailySpendCache, type DailySpendEstimate, type SpendClient } from "./claude";

const GOOD = { currency: "JPY", low: 6000, typical: 9000, high: 15000, sources: ["https://example.com/tokyo-costs"] };

function textResponse(obj: unknown, wrap = false) {
  const text = wrap ? "```json\n" + JSON.stringify(obj) + "\n```" : JSON.stringify(obj);
  return {
    stop_reason: "end_turn",
    content: [
      { type: "server_tool_use", name: "web_search" },
      { type: "web_search_tool_result", content: [] },
      { type: "text", text: "Searching done." },
      { type: "text", text },
    ],
  };
}

function fakeClient(response: unknown | (() => never)) {
  const calls: Array<Record<string, unknown>> = [];
  const client: SpendClient = {
    messages: {
      create: async (params) => {
        calls.push(params as unknown as Record<string, unknown>);
        if (typeof response === "function") return (response as () => never)();
        return response as never;
      },
    },
  };
  return { client, calls };
}

function memoryCache() {
  const store = new Map<string, DailySpendEstimate>();
  const cache: DailySpendCache = {
    get: async (city, year) => store.get(`${city}|${year}`) ?? null,
    put: async (city, year, e) => void store.set(`${city}|${year}`, e),
  };
  return { cache, store };
}

const now = () => new Date("2026-12-10T12:00:00Z");
const req = { city: "Tokyo", year: 2026 };

describe("daily spend provider", () => {
  it("returns low/typical/high in the source currency minor units with sources", async () => {
    const { client, calls } = fakeClient(textResponse(GOOD));
    const p = createDailySpendProvider({ client, cache: memoryCache().cache, now });
    const r = await p.estimate(req);
    expect(r).toMatchObject({
      status: "ok",
      estimate: {
        currency: "JPY",
        low: 6000,
        typical: 9000,
        high: 15000,
        sources: ["https://example.com/tokyo-costs"],
        model: DAILY_SPEND_MODEL,
        fetchedAt: "2026-12-10T12:00:00.000Z",
      },
    });
    expect(calls[0]).toMatchObject({ model: DAILY_SPEND_MODEL });
    expect(JSON.stringify(calls[0]!.tools)).toContain("web_search");
  });

  it("converts decimal amounts to minor units (USD cents)", async () => {
    const { client } = fakeClient(textResponse({ ...GOOD, currency: "USD", low: 40.5, typical: 80, high: 150.25 }, true));
    const r = await createDailySpendProvider({ client, cache: memoryCache().cache, now }).estimate(req);
    expect(r.status === "ok" && [r.estimate.low, r.estimate.typical, r.estimate.high]).toEqual([4050, 8000, 15025]);
  });

  it("caches per city and year and skips the model on a hit", async () => {
    const { client, calls } = fakeClient(textResponse(GOOD));
    const { cache } = memoryCache();
    const p = createDailySpendProvider({ client, cache, now });
    await p.estimate(req);
    const again = await p.estimate(req);
    expect(calls).toHaveLength(1);
    expect(again.status).toBe("ok");
    await p.estimate({ city: "Tokyo", year: 2027 });
    expect(calls).toHaveLength(2);
  });

  const bad: Array<[string, unknown]> = [
    ["no sources", { ...GOOD, sources: [] }],
    ["non-url source", { ...GOOD, sources: ["not a url"] }],
    ["zero amount", { ...GOOD, low: 0 }],
    ["negative amount", { ...GOOD, low: -5 }],
    ["amount rounds to zero minor units", { ...GOOD, currency: "USD", low: 0.001 }],
    ["low above typical", { ...GOOD, low: 9500 }],
    ["typical above high", { ...GOOD, typical: 16000 }],
    ["bad currency", { ...GOOD, currency: "yen" }],
    ["missing field", { currency: "JPY", low: 1, typical: 2, sources: ["https://a.example"] }],
    ["amount as string", { ...GOOD, typical: "9000" }],
  ];
  it.each(bad)("rejects %s as missing and caches nothing", async (_n, payload) => {
    const { client } = fakeClient(textResponse(payload));
    const { cache, store } = memoryCache();
    const r = await createDailySpendProvider({ client, cache, now }).estimate(req);
    expect(r.status).toBe("missing");
    expect(store.size).toBe(0);
  });

  it("is missing when the reply is not JSON, has no text, or the model refuses", async () => {
    for (const resp of [
      { stop_reason: "end_turn", content: [{ type: "text", text: "I could not find it." }] },
      { stop_reason: "end_turn", content: [] },
      { ...textResponse(GOOD), stop_reason: "refusal" },
      { ...textResponse(GOOD), stop_reason: "max_tokens" },
    ]) {
      const r = await createDailySpendProvider({ client: fakeClient(resp).client, cache: memoryCache().cache, now }).estimate(req);
      expect(r.status).toBe("missing");
    }
  });

  it("is missing when the client throws", async () => {
    const { client } = fakeClient(() => {
      throw new Error("429");
    });
    const r = await createDailySpendProvider({ client, cache: memoryCache().cache, now }).estimate(req);
    expect(r).toMatchObject({ status: "missing" });
  });

  it("names a rejected key instead of saying the request failed", async () => {
    for (const status of [401, 403]) {
      const { client } = fakeClient(() => {
        throw Object.assign(new Error(`Anthropic request failed with status ${status}`), { status });
      });
      const p = createDailySpendProvider({ client, cache: memoryCache().cache, now });
      expect(await p.estimate(req)).toEqual({ status: "missing", reason: `provider rejected the key (status ${status})` });
    }
  });

  it("keeps other request failures generic", async () => {
    const { client } = fakeClient(() => {
      throw Object.assign(new Error("boom"), { status: 500 });
    });
    const p = createDailySpendProvider({ client, cache: memoryCache().cache, now });
    expect(await p.estimate(req)).toEqual({ status: "missing", reason: "Claude request failed" });
  });
});

describe("daily spend timeout", () => {
  afterEach(() => vi.useRealTimers());

  it("gives up after 60 s with a clear reason, caches nothing, and aborts the request", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const client: SpendClient = { messages: { create: (_p, opts) => ((signal = opts?.signal), new Promise<never>(() => {})) } };
    const { cache, store } = memoryCache();
    const p = createDailySpendProvider({ client, cache, now });
    const pending = p.estimate(req);
    await vi.advanceTimersByTimeAsync(DAILY_SPEND_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const r = await pending;
    expect(r).toEqual({ status: "missing", reason: "timed out after 60 s" });
    expect(isTimeoutReason((r as { reason: string }).reason)).toBe(true);
    expect(signal?.aborted).toBe(true);
    expect(store.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("daily spend with a real web-search response shape", () => {
  const cite = [{ type: "web_search_result_location", url: "https://example.com/tokyo-costs", title: "Tokyo", cited_text: "..." }];
  const multi = (parts: Array<{ text: string; citations?: unknown[] }>) => ({
    stop_reason: "end_turn",
    content: [
      { type: "text", text: "Searching for {Tokyo} costs." },
      { type: "server_tool_use", name: "web_search", input: { query: "tokyo daily cost" } },
      { type: "web_search_tool_result", content: [] },
      { type: "text", text: "Stray {note}." },
      { type: "server_tool_use", name: "web_search", input: { query: "tokyo food" } },
      { type: "web_search_tool_result", content: [] },
      ...parts.map((p) => ({ type: "text", ...p })),
    ],
  });
  const json = JSON.stringify(GOOD);
  const go = (response: unknown) => createDailySpendProvider({ client: fakeClient(response).client, cache: memoryCache().cache, now }).estimate(req);

  it("joins an answer split across several text blocks", async () => {
    const r = await go(multi([{ text: json.slice(0, 15) }, { text: json.slice(15, 60), citations: cite }, { text: json.slice(60), citations: cite }]));
    expect(r).toMatchObject({ status: "ok", estimate: { currency: "JPY" } });
  });

  it("joins a fenced JSON reply split across blocks", async () => {
    const half = Math.floor(json.length / 2);
    const r = await go(multi([{ text: "```json\n" + json.slice(0, half) }, { text: json.slice(half), citations: cite }, { text: "\n```" }]));
    expect(r).toMatchObject({ status: "ok" });
  });
});
