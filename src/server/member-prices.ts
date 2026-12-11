// Prices a member found by hand: a hotel total, a daily budget, a fare. Any member adds one as
// themselves; the author or the coordinator removes it (the coordinator never touches another
// member's private `mine` entry). The trip's currency and the author come from the server.
import { requireMember, requireUser } from "./access";
import { canRemoveManual } from "./constraints";
import { parseMajorToMinor } from "@/domain/money/money";
import { ServiceError } from "./errors";
import type { CityCostRow, CostCategory, EntryScope, PricingStore } from "./pricing-store";
import { addCityCostInput, cityPricesInput, parseInput, removeCityCostInput } from "./schemas";
import type { PlanningStore, Store } from "./store";

type Services = Store & PlanningStore & Pick<PricingStore, "listCityCosts" | "insertManualCityCost" | "deleteCityCost">;

/** Lodging is usually one booking the group shares; a daily budget is what that member spends. */
export const DEFAULT_COST_SCOPE: Record<CostCategory, EntryScope> = { lodging: "shared", daily_spend: "mine" };

export interface ManualPriceEntry {
  id: string;
  category: CostCategory;
  scope: EntryScope;
  amountMinor: number;
  currency: string;
  /** Shared entries show their author; a `mine` entry is always the viewer's own. */
  authorName: string;
  addedAt: string;
  checkIn: string | null;
  checkOut: string | null;
  canRemove: boolean;
}

export async function addCityCost(store: Services, raw: unknown): Promise<CityCostRow> {
  const input = parseInput(addCityCostInput, raw);
  const userId = await requireUser(store);
  await requireMember(store, input.tripId, userId);
  const trip = await store.getTrip(input.tripId);
  if (!trip) throw new ServiceError("not_found");
  const destinations = await store.listDestinations(input.tripId);
  if (!destinations.some((d) => d.id === input.destinationId)) throw new ServiceError("not_found");
  return store.insertManualCityCost({
    tripId: input.tripId,
    destinationId: input.destinationId,
    category: input.category,
    amountMinor: input.amountMinor,
    currency: trip.baseCurrency,
    scope: input.scope ?? DEFAULT_COST_SCOPE[input.category],
    pricedCheckIn: input.checkIn,
    pricedCheckOut: input.checkOut,
    createdBy: userId,
  });
}

export async function removeCityCost(store: Services, raw: unknown): Promise<void> {
  const { tripId, costId } = parseInput(removeCityCostInput, raw);
  const userId = await requireUser(store);
  const role = await requireMember(store, tripId, userId);
  const row = (await store.listCityCosts(tripId)).find((c) => c.id === costId);
  // Machine rows are not removable by anyone here; unseen rows (another's `mine`) do not exist.
  if (!row || row.source !== "manual") throw new ServiceError("not_found");
  if (!canRemoveManual(row, userId, role)) throw new ServiceError("forbidden");
  if (!(await store.deleteCityCost(tripId, costId))) throw new ServiceError("not_found");
}

/** Manual entries for one city that the caller may see, newest first. */
export async function getCityPrices(store: Services, raw: unknown): Promise<ManualPriceEntry[]> {
  const { tripId, destinationId } = parseInput(cityPricesInput, raw);
  const userId = await requireUser(store);
  const role = await requireMember(store, tripId, userId);
  const [costs, members] = await Promise.all([store.listCityCosts(tripId), store.listMembers(tripId)]);
  const name = new Map(members.map((m) => [m.userId, m.displayName.trim() || "A member"]));
  return costs
    .filter((c) => c.destinationId === destinationId && c.source === "manual")
    .sort((a, b) => Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt))
    .map((c) => ({
      id: c.id,
      category: c.category,
      scope: c.scope,
      amountMinor: c.midMinor,
      currency: c.currency,
      authorName: c.createdBy ? (name.get(c.createdBy) ?? "A former member") : "A former member",
      addedAt: c.fetchedAt,
      checkIn: c.pricedCheckIn,
      checkOut: c.pricedCheckOut,
      canRemove: canRemoveManual(c, userId, role),
    }));
}

/** A plain amount typed by a member, read in the trip's currency (never a currency the client names). */
export async function tripAmountToMinor(store: Services, tripId: string, text: unknown): Promise<number> {
  const userId = await requireUser(store);
  await requireMember(store, tripId, userId);
  const trip = await store.getTrip(tripId);
  if (!trip) throw new ServiceError("not_found");
  const minor = typeof text === "string" ? parseMajorToMinor(text, trip.baseCurrency) : null;
  if (minor === null || minor <= 0) throw new ServiceError("invalid_input", "Enter a plain amount above zero, for example 1200.");
  return minor;
}
