// Nightly room rates per city from Claude, no web search: a model estimate, never a live quote.
// The model reports USD per room (two people) in three tiers; our code converts to the trip
// currency (see ../fx). Anything that fails validation is `missing`, never zero.
import { z } from "zod";
import { DAILY_SPEND_MODEL, KEY_REJECTED, type SpendClient } from "../daily-spend/claude";

export const LODGING_PROVIDER = "claude_lodging_estimate";
/** An estimate for a city and year is reused this long. */
export const LODGING_CACHE_MS = 90 * 24 * 3600 * 1000;
export const LODGING_TIMEOUT_MS = 30_000;
const MAX_TOKENS = 1024;
/** A room for two outside this USD range per night is treated as a bad answer, not a price. */
export const MIN_ROOM_USD = 8;
export const MAX_ROOM_USD = 5000;
/** A high tier more than this many times the low tier is not a believable spread. */
export const MAX_SPREAD = 15;
const TIMED_OUT = "timed out";

/** Rates are USD per room per night; a room sleeps two. */
export interface LodgingEstimate {
  lowUsd: number;
  typicalUsd: number;
  highUsd: number;
  /** One line per tier saying what it assumes. */
  basis: { low: string; typical: string; high: string };
  model: string;
  fetchedAt: string;
}

export type LodgingResult = { status: "ok"; estimate: LodgingEstimate } | { status: "missing"; reason: string };

export interface LodgingProvider {
  estimate(req: { city: string; year: number }): Promise<LodgingResult>;
}

const basisLine = z.string().trim().min(1).max(200);
const replySchema = z.object({
  low: z.number().positive().finite(),
  typical: z.number().positive().finite(),
  high: z.number().positive().finite(),
  basis: z.object({ low: basisLine, typical: basisLine, high: basisLine }),
});

const SYSTEM = [
  "You estimate the nightly price of one room for two people in a city, in US dollars, for the given year.",
  "Tiers: low is a hostel (two dorm beds or a private hostel room); typical is a mid-range Airbnb (one bedroom) or a 3-star hotel; high is a 4-star hotel.",
  "Use typical shoulder-season prices, taxes included. Do not browse; give your best estimate.",
  "Reply with only a JSON object: {\"low\": number, \"typical\": number, \"high\": number, \"basis\": {\"low\": string, \"typical\": string, \"high\": string}}.",
  "Each basis is one short line saying what the tier assumes. low <= typical <= high, all above zero.",
].join(" ");

function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = (fenced?.[1] ?? text).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

/** Checks the three rates; returns why they are unusable, or null. */
export function lodgingRatesProblem(low: number, typical: number, high: number): string | null {
  if (!(low <= typical && typical <= high)) return "Rates are not ordered low <= typical <= high";
  if (low < MIN_ROOM_USD || high > MAX_ROOM_USD) return "Rates are outside a believable range";
  if (high > low * MAX_SPREAD) return "Rates spread too wide to be believable";
  return null;
}

export function createLodgingProvider(deps: { client: SpendClient; now?: () => Date; timeoutMs?: number }): LodgingProvider {
  const timeoutMs = deps.timeoutMs ?? LODGING_TIMEOUT_MS;
  const now = deps.now ?? (() => new Date());
  const missing = (reason: string): LodgingResult => ({ status: "missing", reason });

  return {
    async estimate({ city, year }) {
      let res;
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve("timeout");
        }, timeoutMs);
      });
      try {
        const call = deps.client.messages.create(
          { model: DAILY_SPEND_MODEL, max_tokens: MAX_TOKENS, system: SYSTEM, messages: [{ role: "user", content: `City: ${city}. Year: ${year}. Estimate nightly room rates.` }] },
          { signal: controller.signal },
        );
        call.catch(() => undefined);
        const first = await Promise.race([call, timeout]);
        if (first === "timeout") return missing(`${TIMED_OUT} after ${timeoutMs / 1000} s`);
        res = first;
      } catch (err) {
        const status = (err as { status?: unknown } | null)?.status;
        if (status === 401 || status === 403) return missing(`${KEY_REJECTED} (status ${status})`);
        return missing("Claude request failed");
      } finally {
        clearTimeout(timer);
      }
      if (res.stop_reason !== "end_turn") return missing(`Claude stopped with ${res.stop_reason ?? "no reason"}`);
      const text = [...res.content].reverse().find((b) => b.type === "text" && b.text)?.text;
      if (!text) return missing("Claude returned no text");
      const parsed = replySchema.safeParse(extractJson(text));
      if (!parsed.success) return missing("Claude output failed validation");
      const d = parsed.data;
      const problem = lodgingRatesProblem(d.low, d.typical, d.high);
      if (problem) return missing(problem);
      return { status: "ok", estimate: { lowUsd: d.low, typicalUsd: d.typical, highUsd: d.high, basis: d.basis, model: DAILY_SPEND_MODEL, fetchedAt: now().toISOString() } };
    },
  };
}
