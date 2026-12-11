// Nightly room rates per city and month from Claude with the web search tool: a grounded estimate,
// never a live quote. The model reports USD per room (two people) in three tiers; our code converts
// to the trip currency (see ../fx). Anything that fails validation is `missing`, never zero.
import { z } from "zod";
import { answerText, DAILY_SPEND_MAX_SEARCHES, DAILY_SPEND_MODEL, DAILY_SPEND_TIMEOUT_MS, KEY_REJECTED, type SpendClient } from "../daily-spend/claude";
import { referenceBand } from "./reference";

export const LODGING_PROVIDER = "claude_lodging_estimate";
/** An estimate for a city and month is reused this long. */
export const LODGING_CACHE_MS = 90 * 24 * 3600 * 1000;
/** Web search makes the request slow, so it gets the same limit as daily spend. */
export const LODGING_TIMEOUT_MS = DAILY_SPEND_TIMEOUT_MS;
/** Lodging needs fewer searches than daily spend: one or two price pages per tier. */
export const LODGING_MAX_SEARCHES = Math.min(3, DAILY_SPEND_MAX_SEARCHES);
const MAX_TOKENS = 4096;
/** A room for two outside this USD range per night is treated as a bad answer, not a price. */
export const MIN_ROOM_USD = 12;
export const MAX_ROOM_USD = 3000;
/** A high tier more than this many times the low tier is not a believable spread. */
export const MAX_SPREAD = 12;
const TIMED_OUT = "timed out";
const RAW_MAX = 4000;

/** Rates are USD per room per night; a room sleeps two. */
export interface LodgingEstimate {
  lowUsd: number;
  typicalUsd: number;
  highUsd: number;
  /** One line per tier saying what it assumes. */
  basis: { low: string; typical: string; high: string };
  /** Pages the figures came from. */
  sources: string[];
  /** Calendar month (1 to 12) the rates are for. */
  month: number;
  model: string;
  fetchedAt: string;
}

export type LodgingResult = { status: "ok"; estimate: LodgingEstimate } | { status: "missing"; reason: string; /** Only set when the provider was built with `captureRaw` (the check script); never stored or sent to clients. */ raw?: string };

export interface LodgingProvider {
  estimate(req: { city: string; year: number; month: number }): Promise<LodgingResult>;
}

const basisLine = z.string().trim().min(1).max(300);
const replySchema = z.object({
  low: z.number().positive().finite(),
  typical: z.number().positive().finite(),
  high: z.number().positive().finite(),
  basis: z.object({ low: basisLine, typical: basisLine, high: basisLine }),
  sources: z.array(z.url({ protocol: /^https?$/ })).min(1).max(10),
});

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (month: number): string => MONTHS[month - 1] ?? "";

const SYSTEM = [
  "You estimate the price of ONE room for TWO people for ONE night in a city, in US dollars, for a given month and year.",
  "Use web search (Booking.com, Hostelworld, Airbnb, Expedia or similar) and base the figures on current prices you find for that month, so seasonality and local events count. Do not answer from memory.",
  "Prices are per room per night, not per person and not for the whole stay. Include taxes and fees. If a source shows another currency, convert it to US dollars at the current rate.",
  "Tiers: low is a hostel (a private hostel room, or two dorm beds); typical is an Airbnb or a cheaper to mid-range hotel; high is a nicer bed and breakfast, a hotel in a nicer area, or a really nice hotel.",
  "Scale example, for format only and not for this city: Lisbon in May is low 55, typical 120, high 260.",
  "Reply with only a JSON object: {\"low\": number, \"typical\": number, \"high\": number, \"basis\": {\"low\": string, \"typical\": string, \"high\": string}, \"sources\": [URLs you used]}.",
  "Each basis is one short line saying what the tier assumes. low <= typical <= high, all above zero, all US dollars per room per night. If you cannot find supported figures, reply {}.",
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
export function lodgingRatesProblem(low: number, typical: number, high: number, city?: string): string | null {
  if (!(low <= typical && typical <= high)) return "Rates are not ordered low <= typical <= high";
  if (low < MIN_ROOM_USD || high > MAX_ROOM_USD) return "Rates are outside a believable range";
  if (high > low * MAX_SPREAD) return "Rates spread too wide to be believable";
  if (!(high > low)) return "Rates are identical across tiers";
  const band = city ? referenceBand(city) : null;
  if (band && (typical < band.min || typical > band.max)) return "Typical rate is outside what is believable for this city";
  return null;
}

export function createLodgingProvider(deps: { client: SpendClient; now?: () => Date; timeoutMs?: number; captureRaw?: boolean }): LodgingProvider {
  const timeoutMs = deps.timeoutMs ?? LODGING_TIMEOUT_MS;
  const now = deps.now ?? (() => new Date());
  const missing = (reason: string): LodgingResult => ({ status: "missing", reason });

  return {
    async estimate({ city, year, month }) {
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
          { model: DAILY_SPEND_MODEL, max_tokens: MAX_TOKENS,
            system: SYSTEM,
            tools: [{ type: "web_search_20260318", name: "web_search", max_uses: LODGING_MAX_SEARCHES }],
            messages: [{ role: "user", content: `City: ${city}. Month: ${monthName(month)} ${year}. Estimate the nightly price of a room for two in each tier.` }],
          },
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
      const text = answerText(res.content);
      if (!text) return missing("Claude returned no text");
      const withRaw = (reason: string): LodgingResult => (deps.captureRaw ? { status: "missing", reason, raw: text.slice(0, RAW_MAX) } : missing(reason));
      const parsed = replySchema.safeParse(extractJson(text));
      if (!parsed.success) return withRaw("Claude output failed validation");
      const d = parsed.data;
      const problem = lodgingRatesProblem(d.low, d.typical, d.high, city);
      if (problem) return withRaw(problem);
      return { status: "ok", estimate: { lowUsd: d.low, typicalUsd: d.typical, highUsd: d.high, basis: d.basis, sources: d.sources, month, model: DAILY_SPEND_MODEL, fetchedAt: now().toISOString() } };
    },
  };
}
