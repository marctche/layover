import { minorUnitDigits, type Money } from "./money/money";
import { shortDate } from "./engine/evaluate";
import type { PriceSource } from "./trip/types";

/** 330 as "5h 30m", 120 as "2h", 45 as "45m". */
export function formatDuration(minutes: number): string {
  const m = Math.round(Math.abs(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}m`;
  return rest === 0 ? `${h}h` : `${h}h ${rest}m`;
}

/** "1 night", "5 nights". Never abbreviated. */
export function formatNights(n: number): string {
  return `${Math.abs(n)} ${Math.abs(n) === 1 ? "night" : "nights"}`;
}

/** "Apr 6 to Apr 24" (the year is shown by the page, not repeated per route). */
export function formatDateSpan(start: string, end: string): string {
  return `${shortDate(start)} to ${shortDate(end)}`;
}

/** Whole currency units, sign dropped: 59_950 CAD minor units as "$600". Used for "about" figures. */
export function formatWhole(m: Money, locale = "en-CA"): string {
  const digits = minorUnitDigits(m.currency);
  const major = Math.round(Math.abs(m.amountMinor) / 10 ** digits);
  return new Intl.NumberFormat(locale, { style: "currency", currency: m.currency, maximumFractionDigits: 0 }).format(major);
}

/** What each price source is called on screen. Nothing saved or estimated is ever called live. */
export const SOURCE_LABELS: Record<PriceSource, string> = {
  live: "Saved quote",
  manual: "Manual price",
  estimate: "Estimate",
  synthetic: "Demo price",
};
