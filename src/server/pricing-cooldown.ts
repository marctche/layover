// The manual-refresh limit, kept apart from the route logic so the pricing service can
// enforce it too without importing the session and access code.
import type { PricingRunRow } from "./pricing-store";

export const MANUAL_REFRESH_COOLDOWN_MS = 60 * 60 * 1000;

/**
 * A manual run counts against the hourly limit unless it failed having spent nothing, so a
 * refresh that dies at start can be retried. A failed run that made paid calls counts: it
 * cost real money. The per-trip and daily caps still bound the cost.
 */
export function countsAgainstLimit(run: Pick<PricingRunRow, "status" | "searchesUsed"> | null): boolean {
  return run !== null && (run.status !== "failed" || run.searchesUsed > 0);
}
