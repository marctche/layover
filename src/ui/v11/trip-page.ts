import { notFound } from "next/navigation";
import { requireReadyUser } from "@/app/_lib/request";
import { getTripWorkspaceView, listMyTrips, ServiceError, type TripWorkspaceView } from "@/server";
import { buildLiveTrip, type LiveTrip } from "./live";

/**
 * Auth and membership for every /trips/[id]/* page. The user is verified on the server (the proxy
 * only does an optimistic check) and non-members and unknown ids look the same: a 404.
 */
export async function loadTripPage(
  tripId: string,
  here: string,
): Promise<{ view: TripWorkspaceView; live: LiveTrip; displayName: string }> {
  const { store, displayName } = await requireReadyUser(here);
  let view: TripWorkspaceView;
  try {
    view = await getTripWorkspaceView(store, { tripId });
  } catch (error) {
    if (error instanceof ServiceError && (error.code === "not_found" || error.code === "invalid_input")) notFound();
    throw error;
  }
  const trips = await listMyTrips(store);
  return { view, live: buildLiveTrip(view, trips, displayName).live, displayName };
}
