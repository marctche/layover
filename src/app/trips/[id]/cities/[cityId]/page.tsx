import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireReadyUser } from "@/app/_lib/request";
import { getCityDetailView, getCityPrices, getTripWorkspaceView, initialsOf, listMyTrips, ServiceError, type CityDetailView, type ManualPriceEntry, type TripWorkspaceView } from "@/server";
import { CityScreen } from "./city-screen";

export const metadata = { title: "City | Layover" };

export default function CityPage({ params }: PageProps<"/trips/[id]/cities/[cityId]">) {
  return (
    <Suspense fallback={<main className="page py-28 text-ink-muted">Loading...</main>}>
      <City params={params} />
    </Suspense>
  );
}

async function City({ params }: { params: PageProps<"/trips/[id]/cities/[cityId]">["params"] }) {
  const { id, cityId } = await params;
  const { store, displayName } = await requireReadyUser(`/trips/${encodeURIComponent(id)}/cities/${encodeURIComponent(cityId)}`);
  let detail: CityDetailView;
  let workspace: TripWorkspaceView;
  let prices: ManualPriceEntry[];
  try {
    [detail, workspace, prices] = await Promise.all([
      getCityDetailView(store, { tripId: id, destinationId: cityId }),
      getTripWorkspaceView(store, { tripId: id }),
      getCityPrices(store, { tripId: id, destinationId: cityId }),
    ]);
  } catch (error) {
    if (error instanceof ServiceError && (error.code === "not_found" || error.code === "invalid_input")) notFound();
    throw error;
  }
  const trips = await listMyTrips(store);
  return <CityScreen detail={detail} workspace={workspace} prices={prices} trips={trips.map((t) => ({ id: t.id, name: t.name }))} initials={initialsOf(displayName)} />;
}
