// Plain templated sentences built only from engine numbers. No model is involved, so every figure
// in these strings is one the engine computed. Wording that needs judgement belongs to Phase 4.
import { money } from "./money/money";
import type { RouteDiff } from "./engine/diff";
import { shortDate } from "./engine/evaluate";
import type { LabEdit } from "./engine/lab-edits";
import { formatDuration, formatNights, formatWhole } from "./format";

type NameOf = (cityId: string) => string;

const list = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

function costBit(deltaMinor: number | undefined, currency: string): string {
  if (deltaMinor === undefined) return "";
  if (deltaMinor === 0) return "same cost each";
  return `${formatWhole(money(deltaMinor, currency))} ${deltaMinor < 0 ? "less" : "more"} each`;
}

const timeBit = (minutes: number) => (minutes === 0 ? "" : `${formatDuration(minutes)} ${minutes < 0 ? "less" : "more"} in transit`);

/**
 * One to three sentences for a route card. The first route in the list is described on its own;
 * the others are described against it, because "what do I give up or gain" is the question.
 */
export function routeSummary(args: {
  /** This route compared with the first route, or null for the first route itself. */
  diff: RouteDiff | null;
  nameOf: NameOf;
  currency: string;
  /** The viewer's own Love it cities this route includes, if they ranked any. */
  loveIt: { covered: number; total: number } | null;
  travelMinutes: number;
  costMinor: number;
}): string[] {
  const { diff, nameOf, currency, loveIt } = args;
  if (!diff) {
    const out: string[] = [];
    if (loveIt) out.push(`Includes ${loveIt.covered} of your ${loveIt.total} Love it ${loveIt.total === 1 ? "city" : "cities"}.`);
    out.push(`About ${formatWhole(money(args.costMinor, currency))} each with ${formatDuration(args.travelMinutes)} in transit.`);
    return out;
  }
  const out: string[] = [];
  const added = diff.citiesAdded.map(nameOf);
  const removed = diff.citiesRemoved.map(nameOf);
  if (added.length > 0 && removed.length > 0) out.push(`Swaps ${list(removed)} for ${list(added)}.`);
  else if (added.length > 0) out.push(`Adds ${list(added)}.`);
  else if (removed.length > 0) out.push(`Drops ${list(removed)}.`);
  else if (diff.order.changed) out.push("Same cities in a different order.");
  else out.push("Same cities and order with different nights.");

  const bits = [costBit(diff.viewerCost?.total.amountMinor, currency), timeBit(diff.travelMinutesDelta)].filter(Boolean);
  if (bits.length > 0) out.push(`${bits.join(" and ")} than the first route.`.replace(/^./, (c) => c.toUpperCase()));
  if (loveIt && loveIt.total > 0) out.push(`Includes ${loveIt.covered} of your ${loveIt.total} Love it ${loveIt.total === 1 ? "city" : "cities"}.`);
  return out.slice(0, 3);
}

/** The one-line note under the ask bar after changes are applied. */
export function labNote(edits: readonly LabEdit[], diff: RouteDiff, nameOf: NameOf, currency: string): string {
  const parts = edits.map((e) => {
    if (e.type === "remove") return `No ${nameOf(e.cityId)}`;
    if (e.type === "add") return `Plus ${nameOf(e.cityId)}`;
    if (e.type === "nights") return `${nameOf(e.cityId)} resized`;
    if (e.type === "swap") return `${nameOf(e.cityId)} and ${nameOf(e.withCityId)} swapped`;
    return `${nameOf(e.cityId)} moved`;
  });
  const subject = parts.length > 2 ? `${parts.length} changes` : parts.join(", ");
  const bits: string[] = [];
  if (diff.nightsDelta !== 0) {
    const startMoved = diff.startDate.from !== diff.startDate.to;
    bits.push(`${formatNights(diff.nightsDelta)} ${diff.nightsDelta < 0 ? "shorter" : "longer"}${startMoved ? `, starts ${shortDate(diff.startDate.to)}` : ""}`);
  }
  const cost = diff.viewerCost?.total.amountMinor;
  if (cost !== undefined) bits.push(costBit(cost, currency));
  const time = timeBit(diff.travelMinutesDelta);
  if (time && bits.length < 3) bits.push(time);
  return `${subject}: ${bits.slice(0, 3).join(", ")}.`;
}
