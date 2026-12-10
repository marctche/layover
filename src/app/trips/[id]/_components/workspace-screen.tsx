import Link from "next/link";
import { Toaster } from "sonner";
import { AppNav } from "@/components/app-nav";
import { StampDefs } from "@/components/flag-stamp";
import type { MapMarker } from "@/components/dot-map";
import airports from "@/data/airports.json";
import { bandLabel } from "@/domain/budget/bands";
import type { Airport } from "@/domain/airports/search";
import type { InviteRow } from "@/server/store";
import type { TripWorkspaceView } from "@/server";
import { CreateInviteForm, RemoveMemberButton, RevokeInviteButton } from "../forms";
import { BudgetCard } from "./budget-card";
import { CitiesSection } from "./cities-section";
import { DatesSection } from "./dates-section";
import { NextStepDeck } from "./next-step-deck";
import { RequestsPanel } from "./requests-panel";
import { CompareRoutesButton, OpenRankingButton } from "./stage-control";
import { WorkspaceMap } from "./workspace-map";

const AIRPORTS = airports as Airport[];

const STEPS = [
  { id: "suggest_and_rate", label: "Suggest and rate" },
  { id: "rank_cities", label: "Rank cities" },
  { id: "compare_routes", label: "Compare routes" },
  { id: "approved", label: "Approve plan" },
] as const;

const range = (a: string | null, b: string | null) => {
  if (!a || !b) return "Dates open";
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-CA", { timeZone: "UTC", ...o });
  return `${f(a, { month: "short", day: "numeric" })} to ${f(b, { month: "short", day: "numeric" })}, ${b.slice(0, 4)}`;
};

const palette = (i: number) => `oklch(0.93 0.04 ${(i * 70 + 20) % 360})`;

export function WorkspaceScreen({
  view,
  trips,
  initials,
  invites = [],
}: {
  view: TripWorkspaceView;
  trips: { id: string; name: string }[];
  initials: string;
  invites?: InviteRow[];
}) {
  const { trip } = view;
  const isCoordinator = view.viewerRole === "coordinator";
  const me = view.members.find((m) => m.userId === view.viewerId);
  const stageIndex = STEPS.findIndex((s) => s.id === view.stage);
  // Routes open once everyone has ranked, or when the coordinator moves the group on.
  const routesOpen = view.readyForRoutes || view.stage === "compare_routes" || view.stage === "approved";
  const allCities = view.countries.flatMap((g) => g.cities);
  const acceptedCount = allCities.filter((c) => c.status === "accepted").length;
  const unrated = allCities.filter((c) => c.myZone === null).length;

  const markers: MapMarker[] = allCities.flatMap((c) =>
    c.lat != null && c.lng != null
      ? [{
          id: c.id,
          label: c.name.split(",")[0] ?? c.name,
          sub: c.status === "suggested" ? `Suggested by ${c.suggestedByName}` : c.fixedEvents.some((e) => e.status === "accepted") ? `Fixed: ${c.fixedEvents[0]!.label}` : c.mustVisit ? "Must-visit" : "In plan",
          lat: c.lat,
          lng: c.lng,
          tone: c.status === "suggested" ? ("waiting" as const) : c.pinned ? ("pinned" as const) : ("plan" as const),
          countryCode: c.countryCode,
        }]
      : [],
  );
  const origin = (() => {
    const a = AIRPORTS.find((x) => x.iata === view.departureAirport);
    return a && view.departureAirport ? { code: view.departureAirport, lat: a.lat, lng: a.lng } : null;
  })();

  const activeInvites = invites.filter((i) => i.revokedAt === null && new Date(i.expiresAt) > new Date());

  return (
    <>
      <StampDefs />
      <Toaster position="bottom-center" />
      <AppNav
        trips={trips}
        current={{ id: trip.id, name: trip.name }}
        active="overview"
        notifications={view.notifications}
        initials={initials}
        rankLocked={view.stage === "suggest_and_rate"}
        routesLocked={!routesOpen}
      />
      <main className="page pb-24 pt-24">
        <div className="grid gap-8 min-[1140px]:grid-cols-12">
          <div className="min-w-0 min-[1140px]:col-span-8">
            <WorkspaceMap markers={markers} origin={origin} />
          </div>

          <div className="min-w-0 min-[1140px]:col-span-4">
            <h1 className="display" style={{ fontSize: "clamp(2.5rem, 5vw, 4.5rem)" }}>{trip.name}</h1>
            <p className="mt-5 text-lg" style={{ fontWeight: 400 }}>{range(trip.startDate, trip.endDate)}</p>
            <p className="mt-1 text-ink-2">
              {view.nights ? <span>{view.nights} {view.nights === 1 ? "night" : "nights"}</span> : null}
              {view.nights && view.departureAirport ? " · " : null}
              {view.departureAirport ? <>Everyone flies out of <span className="mono font-semibold text-ink">{view.departureAirport}</span></> : null}
            </p>

            <ul className="mt-5 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-hairline pt-4" aria-label="Crew">
              {view.members.map((m, i) => (
                <li key={m.userId} className="flex items-center gap-2">
                  <span className="avatar" style={{ background: palette(i), boxShadow: "none" }}>{m.initials}</span>
                  <span className="font-medium">{m.name}</span>
                  <span className="text-xs text-ink-muted">{m.userId === view.viewerId ? "You" : m.role === "coordinator" ? "Coordinator" : ""}</span>
                </li>
              ))}
            </ul>

            <div className="mt-5 border-t border-hairline pt-4">
              <p className="flex items-baseline gap-3">
                <span className="mono text-ink-muted">Step {stageIndex + 1} of 4</span>
                <span className="font-medium">{STEPS[stageIndex]!.label}</span>
              </p>
              <ol className="mt-2 grid grid-cols-4 gap-1.5" aria-label="Planning stages">
                {STEPS.map((s, i) => (
                  <li key={s.id} className="min-w-0">
                    <span className="block h-[3px] rounded-full" style={{ background: i <= stageIndex ? "var(--ink)" : "var(--track)" }} />
                    <span className="mt-1.5 flex items-center gap-1 text-xs text-ink-muted">
                      {i === stageIndex ? <span className="badge badge-olive" style={{ height: 18 }}>Now</span> : null}
                      {i > stageIndex ? (
                        <>
                          <svg width="10" height="10" viewBox="0 0 16 16" role="img" aria-label="Locked" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>
                          <span className="truncate">{s.label}</span>
                        </>
                      ) : i < stageIndex ? <span className="truncate">{s.label}</span> : null}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-ink-2">
                {view.stage === "suggest_and_rate"
                  ? `${view.countries.flatMap((g) => g.cities).reduce((n, c) => n + c.responders.length, 0)} answers in. Ranking opens when the coordinator is ready.`
                  : view.stage === "rank_cities"
                    ? view.waitingOn.length > 0
                      ? `Waiting on ${view.waitingOn.join(", ")} to rank.`
                      : "Everyone has ranked. Comparing routes is the next step."
                    : null}
              </p>
              {isCoordinator && view.stage === "suggest_and_rate" && acceptedCount >= 2 ? (
                <div className="mt-3"><OpenRankingButton tripId={trip.id} /></div>
              ) : null}
              {routesOpen ? (
                <div className="mt-3"><Link href={`/trips/${trip.id}/routes`} className="btn btn-primary btn-sm">Compare routes</Link></div>
              ) : isCoordinator && view.stage === "rank_cities" ? (
                <div className="mt-3"><CompareRoutesButton tripId={trip.id} /></div>
              ) : null}
            </div>

            <div className="mt-6">
              {view.nextSteps.length > 0 ? (
                <NextStepDeck steps={view.nextSteps} viewerName={me?.name ?? "You"} dateLine={range(trip.startDate, trip.endDate).replace(/, \d{4}$/, "")} />
              ) : (
                <div className="postcard p-5" id="next-step">
                  <p className="label">Your next step</p>
                  <p className="title mt-1">
                    {view.waitingOn.length > 0 ? `Waiting on ${view.waitingOn[0]}` : "You are all caught up"}
                  </p>
                  <p className="mt-2 text-ink-2">
                    {view.stage === "rank_cities" && view.waitingOn.length > 0
                      ? "The group moves on once everyone has ranked."
                      : unrated > 0
                        ? "Rate the cities below."
                        : "Nothing is waiting on you right now."}
                  </p>
                  {view.stage === "rank_cities" ? <Link href={`/trips/${trip.id}/rank`} className="btn btn-outline mt-4">Review your ranking</Link> : null}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-[88px] space-y-[88px]">
          <RequestsPanel tripId={trip.id} requests={view.pendingRequests} canReview={isCoordinator} />

          <CitiesSection tripId={trip.id} viewerRole={view.viewerRole} memberCount={view.members.length} groups={view.countries} />

          {trip.startDate && trip.endDate && view.nights ? (
            <div className="grid gap-12 min-[1140px]:grid-cols-[1fr_22rem]">
              <div className="min-w-0"><DatesSection startDate={trip.startDate} endDate={trip.endDate} nights={view.nights} items={view.dayItems} lines={view.routeLines} /></div>
              <section aria-labelledby="crew-h" className="min-w-0">
                <h2 id="crew-h" className="headline">Crew</h2>
                <div className="hairlines mt-4 border-y border-hairline">
                  {view.members.map((m) => (
                    <div key={m.userId} className="flex items-center justify-between gap-3 py-3">
                      <span>
                        <span className="font-medium">{m.name}</span>
                        <span className="block text-xs text-ink-muted">{m.role === "coordinator" ? "Coordinator" : "Member"}</span>
                      </span>
                      <span className="text-right text-xs text-ink-muted">
                        {m.band ? bandLabel(m.band, trip.baseCurrency) : "No budget yet"}
                      </span>
                      {isCoordinator && m.role !== "coordinator" ? <RemoveMemberButton tripId={trip.id} userId={m.userId} name={m.name} /> : null}
                    </div>
                  ))}
                </div>
                <BudgetCard
                  tripId={trip.id}
                  currency={trip.baseCurrency}
                  savedMajor={view.myBudget?.ceilingMinor != null ? Math.round(view.myBudget.ceilingMinor / 100) : null}
                  savedBand={view.myBudget?.band ?? null}
                />
              </section>
            </div>
          ) : null}

          {isCoordinator ? (
            <section aria-labelledby="invite-h">
              <h2 id="invite-h" className="headline">Invite friends</h2>
              <div className="mt-4 max-w-xl">
                <CreateInviteForm tripId={trip.id} />
                {activeInvites.length > 0 ? (
                  <ul className="hairlines mt-4 border-y border-hairline">
                    {activeInvites.map((i) => (
                      <li key={i.id} className="flex items-center justify-between gap-3 py-3">
                        <span className="text-ink-muted">Active until {i.expiresAt.slice(0, 10)}</span>
                        <RevokeInviteButton tripId={trip.id} inviteId={i.id} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-ink-muted">No active invite links.</p>
                )}
              </div>
            </section>
          ) : null}
        </div>
      </main>
    </>
  );
}
