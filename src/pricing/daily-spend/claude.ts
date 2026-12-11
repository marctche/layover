// Daily spend per person per city from Claude with the web search tool. The model
// only reports amounts in its sources' currency; conversion is done by our code
// (see ../fx). Anything that fails validation is `missing`, never zero.
import { z } from "zod";
import { minorUnitDigits, type CurrencyCode } from "@/domain/money/money";

/** The one place the model id lives. */
export const DAILY_SPEND_MODEL = "claude-sonnet-5-5";
export const DAILY_SPEND_MAX_SEARCHES = 5;
/** Start of the reason when the provider refuses the API key; the service does not retry these. */
export const KEY_REJECTED = "provider rejected the key";
const MAX_TOKENS = 4096;
/** The request uses web search and is slow, so it gets longer than a SerpApi call. */
export const DAILY_SPEND_TIMEOUT_MS = 60_000;
const TIMED_OUT = "timed out";
/** A timed-out request is not retried: it would only wait out the limit again. */
export const isTimeoutReason = (reason: string): boolean => reason.startsWith(TIMED_OUT);

/** The slice of the Anthropic SDK this provider uses; tests inject a fake. */
export interface SpendClient {
  messages: {
    create(params: {
      model: string;
      max_tokens: number;
      system: string;
      tools?: ReadonlyArray<Record<string, unknown>>;
      messages: ReadonlyArray<{ role: "user"; content: string }>;
    }, opts?: { signal?: AbortSignal }): Promise<{ stop_reason: string | null; content: ReadonlyArray<{ type: string; text?: string }> }>;
  };
}

/** Amounts are integer minor units of `currency` (the source currency). */
export interface DailySpendEstimate {
  currency: CurrencyCode;
  low: number;
  typical: number;
  high: number;
  sources: string[];
  model: string;
  fetchedAt: string;
}

export type DailySpendResult =
  | { status: "ok"; estimate: DailySpendEstimate; cached: boolean }
  | { status: "missing"; reason: string };

/** Shared across trips: one row per city per calendar year. */
export interface DailySpendCache {
  get(city: string, year: number): Promise<DailySpendEstimate | null>;
  put(city: string, year: number, estimate: DailySpendEstimate): Promise<void>;
}

export interface DailySpendProvider {
  estimate(req: { city: string; year: number }): Promise<DailySpendResult>;
}

/**
 * The model's answer from a web-search response. The final answer is split into several text blocks
 * (one per cited segment), so join, in order, every text block after the last web_search_tool_result;
 * with no tool result, all text blocks. Earlier text is narration between searches and is dropped.
 */
export function answerText(content: ReadonlyArray<{ type: string; text?: string }>): string {
  const lastResult = content.map((b) => b.type).lastIndexOf("web_search_tool_result");
  return content
    .slice(lastResult + 1)
    .filter((b) => b.type === "text" && b.text)
    .map((b) => b.text)
    .join("");
}

const replySchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  low: z.number().positive().finite(),
  typical: z.number().positive().finite(),
  high: z.number().positive().finite(),
  sources: z.array(z.url({ protocol: /^https?$/ })).min(1),
});

const SYSTEM = [
  "You estimate what one traveler spends per day in a city on food, local transport and typical activities, excluding lodging and intercity travel.",
  "Use web search and base the figures on what you find. Report amounts in the currency your sources use, as decimal numbers per person per day.",
  "Reply with only a JSON object: {\"currency\": ISO 4217 code, \"low\": number, \"typical\": number, \"high\": number, \"sources\": [URLs you used]}.",
  "low <= typical <= high, all above zero. If you cannot find supported figures, reply {}.",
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

export function createDailySpendProvider(deps: {
  client: SpendClient;
  cache: DailySpendCache;
  now?: () => Date;
  timeoutMs?: number;
}): DailySpendProvider {
  const timeoutMs = deps.timeoutMs ?? DAILY_SPEND_TIMEOUT_MS;
  const now = deps.now ?? (() => new Date());
  const missing = (reason: string): DailySpendResult => ({ status: "missing", reason });

  return {
    async estimate({ city, year }) {
      const hit = await deps.cache.get(city, year);
      if (hit) return { status: "ok", estimate: hit, cached: true };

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
          {
            model: DAILY_SPEND_MODEL,
            max_tokens: MAX_TOKENS,
            system: SYSTEM,
            tools: [{ type: "web_search_20260318", name: "web_search", max_uses: DAILY_SPEND_MAX_SEARCHES }],
            messages: [{ role: "user", content: `City: ${city}. Year: ${year}. Estimate daily spend per person.` }],
          },
          { signal: controller.signal },
        );
        // The aborted request rejects later; that rejection is expected and must not go unhandled.
        call.catch(() => undefined);
        const first = await Promise.race([call, timeout]);
        if (first === "timeout") return missing(`${TIMED_OUT} after ${timeoutMs / 1000} s`);
        res = first;
      } catch (err) {
        const status = (err as { status?: unknown } | null)?.status;
        // A rejected key never fixes itself, so say so instead of "request failed".
        if (status === 401 || status === 403) return missing(`${KEY_REJECTED} (status ${status})`);
        return missing("Claude request failed");
      } finally {
        clearTimeout(timer);
      }
      if (res.stop_reason !== "end_turn") return missing(`Claude stopped with ${res.stop_reason ?? "no reason"}`);

      const text = answerText(res.content);
      if (!text) return missing("Claude returned no text");
      const parsed = replySchema.safeParse(extractJson(text));
      if (!parsed.success) return missing("Claude output failed validation");
      const d = parsed.data;
      if (!(d.low <= d.typical && d.typical <= d.high)) return missing("Amounts are not ordered low <= typical <= high");

      let digits: number;
      try {
        digits = minorUnitDigits(d.currency);
      } catch {
        return missing("Unknown currency");
      }
      const toMinor = (n: number) => Math.round(n * 10 ** digits);
      const [low, typical, high] = [toMinor(d.low), toMinor(d.typical), toMinor(d.high)];
      if (low < 1) return missing("Amount rounds to zero");

      const estimate: DailySpendEstimate = {
        currency: d.currency,
        low,
        typical,
        high,
        sources: d.sources,
        model: DAILY_SPEND_MODEL,
        fetchedAt: now().toISOString(),
      };
      await deps.cache.put(city, year, estimate);
      return { status: "ok", estimate, cached: false };
    },
  };
}
