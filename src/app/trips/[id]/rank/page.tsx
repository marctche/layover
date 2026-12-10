import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireReadyUser } from "@/app/_lib/request";
import { getTripWorkspaceView, initialsOf, listMyTrips, ServiceError, type TripWorkspaceView } from "@/server";
import { RankScreen } from "./rank-screen";

export const metadata = { title: "Rank cities | Layover" };

export default function RankPage({ params }: PageProps<"/trips/[id]/rank">) {
  return (
    <Suspense fallback={<main className="page py-28 text-ink-muted">Loading...</main>}>
      <Rank params={params} />
    </Suspense>
  );
}

async function Rank({ params }: { params: PageProps<"/trips/[id]/rank">["params"] }) {
  const { id } = await params;
  const { store, displayName } = await requireReadyUser(`/trips/${encodeURIComponent(id)}/rank`);
  let view: TripWorkspaceView;
  try {
    view = await getTripWorkspaceView(store, { tripId: id });
  } catch (error) {
    if (error instanceof ServiceError && (error.code === "not_found" || error.code === "invalid_input")) notFound();
    throw error;
  }
  const trips = await listMyTrips(store);
  return <RankScreen view={view} trips={trips.map((t) => ({ id: t.id, name: t.name }))} initials={initialsOf(displayName)} />;
}
