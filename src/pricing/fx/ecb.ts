// FX from the ECB daily reference rates (free, no key). One fetch per day, cached
// through an injected interface; every conversion keeps the rate and its date.
import { minorUnitDigits, money, type CurrencyCode, type Money } from "@/domain/money/money";

export const ECB_DAILY_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

export class FxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FxError";
  }
}

/** Units of each currency per 1 EUR, as published on `date`. */
export interface FxTable {
  date: string;
  perEur: Record<CurrencyCode, number>;
}

/** Cache keyed by the calendar day (UTC) the table was fetched on. */
export interface FxCache {
  get(day: string): Promise<FxTable | null>;
  put(day: string, table: FxTable): Promise<void>;
}

export type FxFetch = (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface Converted {
  money: Money;
  from: CurrencyCode;
  /** Units of the target currency per 1 unit of the source currency. */
  rate: number;
  /** The ECB publication date of the rate. */
  rateDate: string;
}

export interface FxProvider {
  convert(amount: Money, to: CurrencyCode): Promise<Converted>;
}

export function parseEcbXml(xml: string): FxTable {
  const date = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  if (!date) throw new FxError("ECB response has no rate date");
  const perEur: Record<CurrencyCode, number> = { EUR: 1 };
  for (const m of xml.matchAll(/<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/g)) {
    const rate = Number(m[2]);
    if (Number.isFinite(rate) && rate > 0) perEur[m[1]!] = rate;
  }
  if (Object.keys(perEur).length < 2) throw new FxError("ECB response has no rates");
  return { date, perEur };
}

export function createFxProvider(deps: { fetch: FxFetch; cache: FxCache; now?: () => Date }): FxProvider {
  const now = deps.now ?? (() => new Date());

  async function table(): Promise<FxTable> {
    const day = now().toISOString().slice(0, 10);
    const cached = await deps.cache.get(day);
    if (cached) return cached;
    let res;
    try {
      res = await deps.fetch(ECB_DAILY_URL);
    } catch {
      throw new FxError("ECB request failed");
    }
    if (!res.ok) throw new FxError(`ECB request failed with status ${res.status}`);
    const fresh = parseEcbXml(await res.text());
    await deps.cache.put(day, fresh);
    return fresh;
  }

  return {
    async convert(amount, to) {
      if (amount.currency === to) {
        return { money: amount, from: to, rate: 1, rateDate: (await table()).date };
      }
      const t = await table();
      const src = t.perEur[amount.currency];
      const dst = t.perEur[to];
      if (!src || !dst) throw new FxError(`No ECB rate for ${!src ? amount.currency : to}`);
      const rate = dst / src;
      const major = amount.amountMinor / 10 ** minorUnitDigits(amount.currency);
      const out = Math.round(major * rate * 10 ** minorUnitDigits(to));
      return { money: money(out, to), from: amount.currency, rate, rateDate: t.date };
    },
  };
}
