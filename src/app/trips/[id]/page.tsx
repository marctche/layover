import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireReadyUser } from "@/app/_lib/request";
import { getTripWorkspaceView, initialsOf, listInvites, listMyTrips, ServiceError, type TripWorkspaceView } from "@/server";
import { WorkspaceScreen } from "./_components/workspace-screen";

export const metadata = { title: "Trip | Layover" };

export default function TripPage({ params }: PageProps<"/trips/[id]">) {
  return (
    <Suspense fallback={<main className="page py-28 text-ink-muted">Loading...</main>}>
      <Trip params={params} />
    </Suspense>
  );
}

async function Trip({ params }: { params: PageProps<"/trips/[id]">["params"] }) {
  const { id } = await params;
  const { store, displayName } = await requireReadyUser(`/trips/${encodeURIComponent(id)}`);
  let view: TripWorkspaceView;
  try {
    view = await getTripWorkspaceView(store, { tripId: id });
  } catch (error) {
    // Non-members and unknown ids look the same.
    if (error instanceof ServiceError && (error.code === "not_found" || error.code === "invalid_input")) notFound();
    throw error;
  }
  // Only the coordinator can read invitations. Hashes and tokens are never loaded.
  const [trips, invites] = await Promise.all([
    listMyTrips(store),
    view.viewerRole === "coordinator" ? listInvites(store, { tripId: id }) : Promise.resolve([]),
  ]);
  return <WorkspaceScreen view={view} trips={trips.map((t) => ({ id: t.id, name: t.name }))} initials={initialsOf(displayName)} invites={invites} />;
}
