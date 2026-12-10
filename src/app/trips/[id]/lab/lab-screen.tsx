import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { StampDefs } from "@/components/flag-stamp";
import type { LabPageView } from "@/server";
import { LabWorkspace } from "./lab-workspace";

export function LabScreen({
  view,
  routeId,
  trips,
  initials,
}: {
  view: LabPageView;
  routeId: string;
  trips: { id: string; name: string }[];
  initials: string;
}) {
  const { chrome } = view;
  return (
    <>
      <StampDefs />
      <AppNav
        trips={trips}
        current={{ id: chrome.tripId, name: chrome.tripName }}
        active="routes"
        notifications={chrome.notifications}
        initials={initials}
        rankLocked={chrome.stage === "suggest_and_rate"}
        routesLocked={false}
      />
      <main className="page pb-24 pt-28">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-[68ch]">
            <Link href={`/trips/${chrome.tripId}/routes`} className="text-ink-muted hover:text-ink">← Back to routes</Link>
            <h1 className="display mt-4" style={{ fontSize: "clamp(2.25rem, 5vw, 3.5rem)" }}>Try changes</h1>
            <p className="mt-3 max-w-[56ch] text-ink-2">Cut, trim, reorder or add cities and see what it does to cost, travel and dates. Nothing here is saved or shared.</p>
          </div>
          <span className="badge" role="note">Only you can see this</span>
        </header>

        {view.state === "unavailable" || !view.baseline ? (
          <div className="postcard mt-10 max-w-[56ch] p-5">
            <p className="title">The Lab cannot open this route.</p>
            <p className="mt-2 text-ink-2">{view.message}</p>
            <Link href={`/trips/${chrome.tripId}/routes`} className="btn btn-outline mt-4">Back to routes</Link>
          </div>
        ) : (
          <LabWorkspace tripId={chrome.tripId} routeId={routeId} view={view} />
        )}
      </main>
    </>
  );
}
