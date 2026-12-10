import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { FlagStamp, StampDefs } from "@/components/flag-stamp";
import type { AppHomeCard } from "@/server";
import { HomeMap } from "../home-map";

const dateRange = (a: string | null, b: string | null) => {
  if (!a || !b) return "Dates open";
  const f = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${f(a)} to ${f(b)}, ${b.slice(0, 4)}`;
};

const stageNumber = (s: string) => ({ suggest_and_rate: 1, rank_cities: 2, compare_routes: 3, approved: 4 })[s] ?? 1;

export function HomeScreen({ cards, initials }: { cards: AppHomeCard[]; initials: string }) {
  const markers = cards.flatMap((c) => c.cities.map((city, i) => ({ id: `${c.tripId}-${i}`, label: city.name.split(",")[0] ?? city.name, lat: city.lat, lng: city.lng, tone: "plan" as const })));

  return (
    <>
      <StampDefs />
      <AppNav trips={cards.map((c) => ({ id: c.tripId, name: c.name }))} active="home" notifications={[]} initials={initials} />
      <main className="page grid min-h-dvh gap-10 pb-16 pt-28 lg:grid-cols-[minmax(0,26rem)_1fr] lg:items-start lg:gap-14">
        <div>
          <h1 className="display">Your trips</h1>
          <p className="mt-4 max-w-[40ch] text-ink-2">
            {cards.length === 0 ? "Plan your first trip with friends." : `${cards.length} ${cards.length === 1 ? "trip" : "trips"} in progress. Pick one up or start a new one.`}
          </p>
          <Link href="/trips/new" className="btn btn-primary mt-6">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" stroke="currentColor" strokeWidth="1.6" fill="none"><path d="M7 2v10M2 7h10" /></svg>
            Plan a new trip
          </Link>

          {cards.length === 0 ? (
            <div className="mt-10 border-t border-hairline pt-6 text-ink-2">
              <p className="font-medium text-ink">No trips yet.</p>
              <p className="mt-1 max-w-[44ch]">Start one with the button above, or open the invite link a friend sent you and confirm to join.</p>
            </div>
          ) : (
            <ul className="mt-10 space-y-4">
              {cards.map((c) => (
                <li key={c.tripId}>
                  <Link href={`/trips/${c.tripId}`} className="postcard grid grid-cols-[1fr_auto] gap-4 p-5 transition-transform hover:-translate-y-0.5">
                    <div className="min-w-0">
                      <h2 className="title truncate">{c.name}</h2>
                      <p className="mt-2 text-ink-2">
                        {dateRange(c.startDate, c.endDate)}
                        {c.nights ? ` · ${c.nights} ${c.nights === 1 ? "night" : "nights"}` : ""}
                      </p>
                      {c.departureAirport ? (
                        <p className="mt-0.5 text-ink-2">Flies out of <span className="mono font-semibold text-ink">{c.departureAirport}</span></p>
                      ) : null}
                      <div className="mt-4 flex items-center justify-between gap-3 border-t border-hairline pt-3">
                        <div className="flex gap-1">
                          {c.members.slice(0, 6).map((m, i) => (
                            <span key={m.userId} className="avatar" style={{ background: `oklch(0.93 0.04 ${(i * 70 + 20) % 360})` }}>{m.initials}</span>
                          ))}
                        </div>
                        <span className="mono text-xs text-ink-muted">{c.members.length} {c.members.length === 1 ? "traveler" : "travelers"}</span>
                      </div>
                      <p className="mt-3"><span className="badge">{`Stage ${stageNumber(c.stage)} of 4: ${c.stageLabel}`}</span></p>
                    </div>
                    <div className="flex flex-col items-center gap-1.5 border-l border-dashed border-hairline-strong pl-4">
                      {c.countries.slice(0, 4).map((k) => (
                        <FlagStamp key={k.code} code={k.code} size={40} label={`Flag of ${k.name}`} />
                      ))}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="min-w-0 lg:sticky lg:top-24">
          <HomeMap markers={markers} />
          {cards.length > 0 ? <p className="mt-2 text-ink-muted">Cities only. Route lines appear once a trip has real routes.</p> : null}
        </div>
      </main>
    </>
  );
}
