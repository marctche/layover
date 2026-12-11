// One SerpApi Google Flights search with an injected fetch. The API key lives in
// the URL, so errors here never carry the URL and the response text is scrubbed.
import type { PlannedLeg } from "@/domain/planner/types";

export const SEARCH_URL = "https://serpapi.com/search.json";
export const CURRENCY = "CAD";
export const ADULTS = 1;

export type SearchParams = Record<string, string>;

export interface SearchCall {
  kind: "one_way" | "multi_city";
  legs: readonly PlannedLeg[];
  /** From the chosen outbound option; makes this the return-leg call of a multi-city search. */
  departureToken?: string;
  /** The trip currency. Defaults to CURRENCY. */
  currency?: string;
}

/** Parameters without the key: safe to hash, cache and log. */
export function buildSearchParams(call: SearchCall): SearchParams {
  const base: SearchParams = {
    engine: "google_flights",
    currency: call.currency ?? CURRENCY,
    gl: "ca",
    hl: "en",
    adults: String(ADULTS),
    travel_class: "1",
  };
  if (call.kind === "one_way") {
    const leg = call.legs[0];
    if (!leg) throw new Error("A one-way search needs one leg");
    return { ...base, type: "2", departure_id: leg.from.join(","), arrival_id: leg.to.join(","), outbound_date: leg.date };
  }
  const multiCity = JSON.stringify(call.legs.map((l) => ({ departure_id: l.from.join(","), arrival_id: l.to.join(","), date: l.date })));
  const params: SearchParams = { ...base, type: "3", multi_city_json: multiCity };
  if (call.departureToken) params.departure_token = call.departureToken;
  return params;
}

export class SerpApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SerpApiError";
  }
}

/** The call failed before reaching the provider, or the provider refused it for auth. SerpApi does not bill it, so callers hand the reserved call back. */
export class SerpApiUnbilledError extends SerpApiError {
  constructor(message: string) {
    super(message);
    this.name = "SerpApiUnbilledError";
  }
}

const INVALID_KEY_BODY = /invalid api key/i;

export const scrubKey = (text: string, apiKey: string): string =>
  apiKey ? text.split(apiKey).join("[redacted]").split(encodeURIComponent(apiKey)).join("[redacted]") : text;

/** A SerpApi call that has not answered in this long is given up on. */
export const SERPAPI_TIMEOUT_MS = 10_000;

export const secondsLabel = (ms: number): string => `${ms / 1000} s`;

/** The call did not answer in time. It may still have been billed, so callers count it as spent. */
export class SerpApiTimeoutError extends SerpApiError {
  constructor(ms: number) {
    super(`timed out after ${secondsLabel(ms)}`);
    this.name = "SerpApiTimeoutError";
  }
}

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

function errorOf(text: string): string {
  try {
    const e = (JSON.parse(text) as { error?: unknown } | null)?.error;
    return typeof e === "string" ? e : "";
  } catch {
    return "";
  }
}

/** Returns the response text with the key removed. Throws a SerpApiError that names neither URL nor key. */
export async function searchOnce(params: SearchParams, deps: { apiKey: string; fetch: FetchLike; timeoutMs?: number }): Promise<string> {
  if (!deps.apiKey) throw new SerpApiUnbilledError("SERPAPI_API_KEY is not set");
  const url = `${SEARCH_URL}?${new URLSearchParams({ ...params, api_key: deps.apiKey }).toString()}`;
  const timeoutMs = deps.timeoutMs ?? SERPAPI_TIMEOUT_MS;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new SerpApiTimeoutError(timeoutMs));
    }, timeoutMs);
  });

  const work = async (): Promise<string> => {
    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await deps.fetch(url, { signal: controller.signal });
    } catch {
      throw new SerpApiUnbilledError("network error reaching the provider");
    }
    const refused = response.status === 401 || response.status === 403;
    let text: string;
    try {
      text = await response.text();
    } catch {
      throw refused ? new SerpApiUnbilledError(`HTTP ${response.status}: unreadable body`) : new SerpApiError(`HTTP ${response.status}: unreadable body`);
    }
    if (refused) throw new SerpApiUnbilledError(`HTTP ${response.status}`);
    if (INVALID_KEY_BODY.test(errorOf(text))) throw new SerpApiUnbilledError(`HTTP ${response.status}: invalid API key`);
    // A provider error body is JSON with an `error` field; verification turns it into a miss.
    if (!response.ok && !text.trimStart().startsWith("{")) throw new SerpApiError(`HTTP ${response.status}`);
    return scrubKey(text, deps.apiKey);
  };
  try {
    return await Promise.race([work(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
