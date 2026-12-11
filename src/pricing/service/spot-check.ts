// A plain-text list of stored live quotes with the Google page each came from, so the owner can
// open a sample and compare the number by hand (layer 3 of price verification).
import { formatMoney, money } from "@/domain/money/money";
import type { LiveQuoteSample } from "@/server/pricing-store";

export function renderSpotCheck(samples: readonly LiveQuoteSample[]): string {
  if (samples.length === 0) return "No live quotes are stored yet, so there is nothing to spot-check.";
  const lines = ["Spot-check: open each link and compare the price by hand.", ""];
  for (const [i, s] of samples.entries()) {
    const route = `${s.originAirport ?? "?"} to ${s.destinationAirport ?? "?"}`;
    const kind = s.kind === "long_haul_fare" ? "round-trip fare" : "one-way leg";
    lines.push(`${i + 1}. ${route} (${kind}) ${formatMoney(money(s.amountMinor, s.currency))}, fetched ${s.fetchedAt}`);
    lines.push(`   trip ${s.tripId}, quote ${s.id}, ${s.provider ?? "unknown provider"}`);
    lines.push(`   ${s.sourceUrl ?? "no link stored"}`);
  }
  return lines.join("\n");
}
