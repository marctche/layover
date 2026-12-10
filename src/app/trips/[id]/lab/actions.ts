"use server";

import { messageFor } from "@/app/_lib/form";
import type { LabEdit } from "@/domain/engine/lab-edits";
import { applyLabAsk, createRequestServices, ServiceError, type LabOutcome } from "@/server";

/**
 * Every Lab change, typed or suggested, comes here as the stops being edited plus a batch of
 * edits. The server re-derives the baseline route itself, authorizes the caller as a member of the
 * trip, and returns a priced result or the reasons it was refused. Nothing is saved.
 */
export async function applyLabEditsAction(
  tripId: string,
  routeId: string,
  stops: { cityId: string; nights: number }[],
  edits: LabEdit[],
): Promise<LabOutcome> {
  try {
    const { store } = await createRequestServices();
    return await applyLabAsk(store, { tripId, routeId, stops, edits });
  } catch (error) {
    // The service words this one for people: the route is no longer one of the options.
    if (error instanceof ServiceError && error.code === "conflict") return { ok: false, reasons: [error.message] };
    return { ok: false, reasons: [messageFor(error, "That change could not be checked. Try again.")] };
  }
}
