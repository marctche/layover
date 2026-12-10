import { SOURCE_LABELS } from "@/domain/format";
import type { AlternativeLabel, PriceSource } from "@/domain";
import { formatMoney, money } from "@/domain/money/money";

/** What each engine label is called on screen. Within Budget is the viewer's own budget only. */
export const LABEL_TEXT: Record<AlternativeLabel, string> = {
  most_wanted: "Most Wanted",
  within_budget: "Within Budget",
  more_balanced: "More Balanced",
  cheapest: "Cheapest",
  least_travel: "Least Travel",
  pareto_alternative: "Alternative",
};

export const LABEL_HINT: Partial<Record<AlternativeLabel, string>> = {
  most_wanted: "Scores highest on the group's rankings.",
  within_budget: "Stays under your own budget. Other budgets are not considered.",
  more_balanced: "Gives a Love it city to more travelers than Most Wanted.",
  cheapest: "Lowest total cost for the group.",
  least_travel: "Least time in transit.",
};

export const sourceText = (sources: PriceSource[]) => sources.map((s) => SOURCE_LABELS[s]).join(", ");

export const moneyText = (minor: number, currency: string) => formatMoney(money(minor, currency));
