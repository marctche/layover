"use server";

import { requestOrigin } from "@/app/_lib/request";
import { messageFor } from "@/app/_lib/form";
import { createInvite, createRequestServices, createTripSetup } from "@/server";

export interface SetupResult {
  error?: string;
  tripId?: string;
  inviteLink?: string;
}

/**
 * Creates the trip from the three setup stages, then an invite link for the postcard. The
 * payload is one JSON string so the stages can build it client-side; the service validates all
 * of it again, and identity and role come from the session, never from the payload.
 */
export async function createTripSetupAction(payload: string): Promise<SetupResult> {
  let raw: unknown;
  try {
    raw = JSON.parse(payload);
  } catch {
    return { error: "Something went wrong with the form. Reload and try again." };
  }
  try {
    const { store } = await createRequestServices();
    const { tripId } = await createTripSetup(store, raw);
    const { token } = await createInvite(store, { tripId });
    return { tripId, inviteLink: `${await requestOrigin()}/join/${token}` };
  } catch (error) {
    return {
      error: messageFor(
        error,
        "Check the setup: pick at least one city, keep the end date after the start, and choose an airport from the list.",
      ),
    };
  }
}
