import { afterEach, describe, expect, it, vi } from "vitest";
import { SerpApiTimeoutError, searchOnce, SERPAPI_TIMEOUT_MS } from "./client";

afterEach(() => vi.useRealTimers());

describe("searchOnce timeout", () => {
  it("gives up after 10 s on a call that never answers, without real waiting", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fetch = (_url: string, init?: { signal?: AbortSignal }) => {
      signal = init?.signal;
      return new Promise<never>(() => {});
    };
    const pending = searchOnce({ engine: "google_flights" }, { apiKey: "k", fetch });
    const settled = expect(pending).rejects.toThrow("timed out after 10 s");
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
