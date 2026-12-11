"use server";

import { revalidatePath } from "next/cache";
import { field, messageFor } from "@/app/_lib/form";
import type { FormState } from "@/app/_lib/form-state";
import { requestOrigin } from "@/app/_lib/request";
import type { BudgetBand } from "@/domain/budget/bands";
import { parseMajorToMinor } from "@/domain/money/money";
import {
  acceptSuggestion,
  addCityCost,
  advanceTripStage,
  createInvite,
  createRequestServices,
  dismissSuggestion,
  proposeFixedEvent,
  removeCityCost,
  removeMember,
  revokeInvite,
  saveMyRankingBoard,
  setCityAnswer,
  setOwnBudgetAmount,
  suggestCity,
  suggestCountry,
  tripAmountToMinor,
  updateDestinationConstraint,
} from "@/server";

// Each action reads raw values, calls the service (which validates and authorizes), refreshes
// the page and reports failures inline. No role or ownership comes from the client.

export interface ActionResult {
  error?: string;
  ok?: boolean;
  /** Only ever the caller's own budget band, returned by saveBudgetAction. */
  band?: BudgetBand | null;
}

const refresh = (tripId: string | undefined) => {
  if (tripId) revalidatePath(`/trips/${tripId}`, "layout");
};

async function run(tripId: string, fallback: string, work: (store: Awaited<ReturnType<typeof createRequestServices>>["store"]) => Promise<unknown>): Promise<ActionResult> {
  try {
    const { store } = await createRequestServices();
    await work(store);
  } catch (error) {
    return { error: messageFor(error, fallback) };
  }
  refresh(tripId);
  return { ok: true };
}

export async function setCityAnswerAction(tripId: string, destinationId: string, zone: string): Promise<ActionResult> {
  return run(tripId, "Choose Love it, Sure or Pass.", (s) => setCityAnswer(s, { tripId, destinationId, zone }));
}

export async function suggestCountryAction(tripId: string, countryCode: string): Promise<ActionResult> {
  return run(tripId, "Choose a country from the list.", (s) => suggestCountry(s, { tripId, countryCode }));
}

export async function suggestCityAction(tripId: string, catalogId: string): Promise<ActionResult> {
  return run(tripId, "Choose a city from the list.", (s) => suggestCity(s, { tripId, catalogId }));
}

export async function reviewSuggestionAction(tripId: string, kind: string, id: string, decision: "accept" | "dismiss"): Promise<ActionResult> {
  return run(tripId, "That request could not be updated.", (s) =>
    decision === "accept" ? acceptSuggestion(s, { tripId, kind, id }) : dismissSuggestion(s, { tripId, kind, id }),
  );
}

export async function proposeFixedEventAction(tripId: string, destinationId: string, label: string, date: string): Promise<ActionResult> {
  return run(tripId, "Name the event and pick a date inside the trip.", (s) => proposeFixedEvent(s, { tripId, destinationId, label, date }));
}

export async function setMustVisitAction(tripId: string, destinationId: string, mustInclude: boolean): Promise<ActionResult> {
  return run(tripId, "That city could not be updated.", (s) => updateDestinationConstraint(s, { tripId, destinationId, mustInclude }));
}

export async function advanceStageAction(tripId: string): Promise<ActionResult> {
  return run(tripId, "The trip could not move forward.", (s) => advanceTripStage(s, { tripId }));
}

export async function saveRankingAction(tripId: string, loveIt: string[], sure: string[], pass: string[]): Promise<ActionResult> {
  return run(tripId, "Your ranking could not be saved.", (s) => saveMyRankingBoard(s, { tripId, loveIt, sure, pass }));
}

/** The exact private budget, typed as a plain amount in the trip currency. */
export async function saveBudgetAction(tripId: string, currency: string, amount: string): Promise<ActionResult> {
  const minor = /^[A-Z]{3}$/.test(currency) ? parseMajorToMinor(amount, currency) : null;
  if (minor === null || minor <= 0) return { error: "Enter your budget as a plain amount, for example 2500." };
  let band: BudgetBand | null = null;
  const result = await run(tripId, "Enter a budget above zero.", async (s) => {
    band = (await setOwnBudgetAmount(s, { tripId, amountMinor: minor })).band;
  });
  return result.error ? result : { ...result, band };
}

export async function createInviteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const tripId = field(formData, "tripId");
  let link: string;
  try {
    const { store } = await createRequestServices();
    const { token } = await createInvite(store, { tripId });
    link = `${await requestOrigin()}/join/${token}`;
  } catch (error) {
    return { error: messageFor(error, "Could not create an invite for this trip.") };
  }
  refresh(tripId);
  return { ok: true, inviteLink: link };
}

export async function revokeInviteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const { store } = await createRequestServices();
    await revokeInvite(store, { inviteId: field(formData, "inviteId") });
  } catch (error) {
    return { error: messageFor(error, "That invite could not be revoked.") };
  }
  refresh(field(formData, "tripId"));
  return { ok: true };
}

export async function removeMemberAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const tripId = field(formData, "tripId");
  try {
    const { store } = await createRequestServices();
    await removeMember(store, { tripId, userId: field(formData, "userId") });
  } catch (error) {
    return { error: messageFor(error, "That member could not be removed.") };
  }
  refresh(tripId);
  return { ok: true };
}

/** A member's own price for a city. The amount is read in the trip currency; scope defaults by category. */
export async function addCityCostAction(
  tripId: string,
  destinationId: string,
  input: { category: string; amount: string; scope?: string; checkIn?: string; checkOut?: string },
): Promise<ActionResult> {
  return run(tripId, "Check the amount and the stay dates.", async (s) => {
    const amountMinor = await tripAmountToMinor(s, tripId, input.amount);
    await addCityCost(s, {
      tripId,
      destinationId,
      category: input.category,
      amountMinor,
      ...(input.scope ? { scope: input.scope } : {}),
      checkIn: input.checkIn || null,
      checkOut: input.checkOut || null,
    });
  });
}

export async function removeCityCostAction(tripId: string, costId: string): Promise<ActionResult> {
  return run(tripId, "That price could not be removed.", (s) => removeCityCost(s, { tripId, costId }));
}
