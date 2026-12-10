import Link from "next/link";
import { Toaster } from "sonner";
import { AppNav } from "@/components/app-nav";
import { FlagStamp, StampDefs } from "@/components/flag-stamp";
import type { TripWorkspaceView } from "@/server";
import { RankBoard, type Board } from "./rank-board";

export function RankScreen({ view, trips, initials }: { view: TripWorkspaceView; trips: { id: string; name: string }[]; initials: string }) {
  const all = view.countries.flatMap((g) => g.cities.map((c) => ({ c, g })));
  const pinned = all.filter(({ c }) => c.status === "accepted" && c.pinned);
  const rankable = all.filter(({ c }) => c.status === "accepted" && !c.pinned);
  const open = view.stage !== "suggest_and_rate" && view.stage !== "approved";

  // Ranked cards keep their saved order; cities with only an open answer follow; no answer means Sure.
  const board: Board = { love_it: [], sure: [], pass: [] };
  for (const zone of ["love_it", "sure", "pass"] as const) {
    board[zone] = rankable
      .filter(({ c }) => (c.myZone ?? "sure") === zone)
      .sort((a, b) => (a.c.myRank ?? 999) - (b.c.myRank ?? 999))
      .map(({ c }) => c.id);
  }

  return (
    <>
      <StampDefs />
      <Toaster position="bottom-center" />
      <AppNav trips={trips} current={{ id: view.trip.id, name: view.trip.name }} active="rank" notifications={view.notifications} initials={initials} rankLocked={!open} routesLocked={!(view.readyForRoutes || view.stage === "compare_routes" || view.stage === "approved")} />
      <main className="page pb-24 pt-28">
        <div className="mx-auto max-w-[820px]">
          <Link href={`/trips/${view.trip.id}`} className="text-ink-muted hover:text-ink">← Back to {view.trip.name}</Link>
          <h1 className="display mt-4" style={{ fontSize: "clamp(2.25rem, 6vw, 3.75rem)" }}>Rank your favourites</h1>
          <p className="mt-4 max-w-[56ch] text-ink-2">
            Put the cities you want most at the top. Order here means how much you want to visit, not travel sequence.
          </p>
          {!open ? (
            <div className="postcard mt-8 p-5">
              <p className="title">Ranking is not open yet.</p>
              <p className="mt-2 text-ink-2">The coordinator opens it once the cities are settled. Keep rating cities on the trip page until then.</p>
            </div>
          ) : (
            <>
              <section className="mt-10 border-t border-hairline pt-8" aria-labelledby="pinned-h">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="pinned-h" className="text-lg" style={{ fontStretch: "108%" }}>Already in the trip</h2>
                  <p className="text-ink-muted">Included automatically in every route. No ranking needed.</p>
                </div>
                {pinned.length === 0 ? <p className="mt-3 text-ink-muted">No must-visit or fixed-event cities.</p> : (
                  <ul className="mt-3 grid gap-px overflow-hidden rounded-xl border border-hairline bg-hairline sm:grid-cols-2">
                    {pinned.map(({ c, g }) => (
                      <li key={c.id} className="flex items-center gap-3 bg-recessed p-4">
                        {g.code ? <FlagStamp code={g.code} size={44} label="" /> : null}
                        <span className="min-w-0 flex-1"><span className="block font-medium">{c.name.split(",")[0]}</span><span className="block text-xs text-ink-muted">{g.name}</span></span>
                        <span className="badge">{c.fixedEvents[0] ? `Fixed: ${c.fixedEvents[0].label}` : "Must-visit"}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="mt-10" aria-labelledby="rank-h">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="rank-h" className="headline">Your ranking</h2>
                  <p className="text-ink-muted">Drag cards between tiers, or use the arrow buttons.</p>
                </div>
                {rankable.length === 0 ? <p className="mt-4 text-ink-muted">No optional cities to rank.</p> : (
                  <RankBoard tripId={view.trip.id} cities={rankable.map(({ c, g }) => ({ id: c.id, name: c.name, countryCode: g.code || null, countryName: g.name }))} initial={board} />
                )}
              </section>
            </>
          )}
        </div>
      </main>
    </>
  );
}
