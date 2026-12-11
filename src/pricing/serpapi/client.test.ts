import { afterEach, describe, expect, it, vi } from "vitest";
import { SerpApiTimeoutError, SerpApiUnbilledError, searchOnce, SERPAPI_TIMEOUT_MS } from "./client";

afterEach(() => vi.useRealTimers());

describe("searchOnce timeout", () => {
  it("gives up after 15 s on a call that never answers, without real waiting", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fetch = (_url: string, init?: { signal?: AbortSignal }) => {
      signal = init?.signal;
      return new Promise<never>(() => {});
    };
    const pending = searchOnce({ engine: "google_flights" }, { apiKey: "k", fetch });
    const settled = expect(pending).rejects.toThrow("timed out after 15 s");
    await vi.advanceTimersByTimeAsync(SERPAPI_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await settled;
    expect(signal?.aborted).toBe(true);
    await expect(pending).rejects.toBeInstanceOf(SerpApiTimeoutError);
  });

  it("times out a body that never finishes", async () => {
    vi.useFakeTimers();
    const fetch = async () => ({ ok: true, status: 200, text: () => new Promise<string>(() => {}) });
    const pending = searchOnce({ a: "1" }, { apiKey: "k", fetch, timeoutMs: 500 });
    const settled = expect(pending).rejects.toThrow("timed out after 0.5 s");
    await vi.advanceTimersByTimeAsync(500);
    await settled;
  });

  it("returns a prompt answer and leaves no timer running", async () => {
    vi.useFakeTimers();
    const text = await searchOnce({ a: "1" }, { apiKey: "k", fetch: async () => ({ ok: true, status: 200, text: async () => '{"x":1}' }) });
    expect(text).toBe('{"x":1}');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("searchOnce billing", () => {
  const ok = (status: number, body: string) => async () => ({ ok: status < 400, status, text: async () => body });

  it("marks a call that never reached the provider as not billed", async () => {
    await expect(searchOnce({ a: "1" }, { apiKey: "", fetch: ok(200, "{}") })).rejects.toBeInstanceOf(SerpApiUnbilledError);
    const down = async (): Promise<never> => {
      throw new Error("ECONNREFUSED");
    };
    await expect(searchOnce({ a: "1" }, { apiKey: "k", fetch: down })).rejects.toBeInstanceOf(SerpApiUnbilledError);
  });

  it("marks an auth refusal as not billed, by status or by error body, and keeps the HTTP status in the message", async () => {
    await expect(searchOnce({ a: "1" }, { apiKey: "k", fetch: ok(401, '{"error":"Invalid API key."}') })).rejects.toThrow(/^HTTP 401/);
    await expect(searchOnce({ a: "1" }, { apiKey: "k", fetch: ok(403, "forbidden") })).rejects.toBeInstanceOf(SerpApiUnbilledError);
    await expect(searchOnce({ a: "1" }, { apiKey: "k", fetch: ok(200, '{"error":"Invalid API key. Your API key should be here: https://serpapi.com/manage-api-key"}') })).rejects.toBeInstanceOf(SerpApiUnbilledError);
  });

  it("still bills other answers: a no-results body, a server error, and a timeout", async () => {
    await expect(searchOnce({ a: "1" }, { apiKey: "k", fetch: ok(200, '{"error":"Google Flights hasn\'t returned any results for this query."}') })).resolves.toContain("hasn");
    const err = await searchOnce({ a: "1" }, { apiKey: "k", fetch: ok(502, "Bad gateway") }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(SerpApiUnbilledError);
    expect(new SerpApiTimeoutError(1000)).not.toBeInstanceOf(SerpApiUnbilledError);
  });
});
