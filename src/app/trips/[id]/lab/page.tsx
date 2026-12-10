import { notFound } from "next/navigation";
import { Suspense } from "react";
import { firstParam, requireReadyUser } from "@/app/_lib/request";
import { getLabView, initialsOf, listMyTrips, ServiceError, type LabPageView } from "@/server";
import { LabScreen } from "./lab-screen";

export const metadata = { title: "Private Lab | Layover" };

export default function LabPage({ params, searchParams }: PageProps<"/trips/[id]/lab">) {
  return (
    <Suspense fallback={<main className="page py-28 text-ink-muted">Loading...</main>}>
      <Lab params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Lab({ params, searchParams }: Pick<PageProps<"/trips/[id]/lab">, "params" | "searchParams">) {
  const { id } = await params;
  const routeId = firstParam((await searchParams).route) ?? "";
  const here = `/trips/${encodeURIComponent(id)}/lab?route=${encodeURIComponent(routeId)}`;
  const { store, displayName } = await requireReadyUser(here);
  let view: LabPageView;
  try {
    view = await getLabView(store, { tripId: id }, routeId);
  } catch (error) {
    if (error instanceof ServiceError && (error.code === "not_found" || error.code === "invalid_input")) notFound();
    throw error;
  }
  const trips = await listMyTrips(store);
  return <LabScreen view={view} routeId={routeId} trips={trips.map((t) => ({ id: t.id, name: t.name }))} initials={initialsOf(displayName)} />;
}
