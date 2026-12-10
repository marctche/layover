import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireReadyUser } from "@/app/_lib/request";
import { getRoutesView, initialsOf, listMyTrips, ServiceError, type RoutesPageView } from "@/server";
import { RoutesScreen } from "./routes-screen";

export const metadata = { title: "Compare routes | Layover" };

export default function RoutesPage({ params }: PageProps<"/trips/[id]/routes">) {
  return (
    <Suspense fallback={<main className="page py-28 text-ink-muted">Loading...</main>}>
      <Routes params={params} />
    </Suspense>
  );
}

async function Routes({ params }: { params: PageProps<"/trips/[id]/routes">["params"] }) {
  const { id } = await params;
  const { store, displayName } = await requireReadyUser(`/trips/${encodeURIComponent(id)}/routes`);
  let view: RoutesPageView;
  try {
    view = await getRoutesView(store, { tripId: id });
  } catch (error) {
    if (error instanceof ServiceError && (error.code === "not_found" || error.code === "invalid_input")) notFound();
    throw error;
  }
  const trips = await listMyTrips(store);
  return <RoutesScreen view={view} trips={trips.map((t) => ({ id: t.id, name: t.name }))} initials={initialsOf(displayName)} />;
}
