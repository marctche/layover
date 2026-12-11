import Link from "next/link";
import { Toaster } from "sonner";
import { AppNav } from "@/components/app-nav";
import { FlagStamp, StampDefs } from "@/components/flag-stamp";
import { formatMoney } from "@/domain/money/money";
import type { CityDetailView, ManualPriceEntry, TripWorkspaceView } from "@/server";
import { AnswerBar } from "../../_components/cities-section";
import { EventForm } from "./event-form";
import { PriceForm, RemovePriceButton } from "./price-form";

const LABEL = { love_it: "Love it", sure: "Sure", pass: "Pass" } as const;

export function CityScreen({ detail, workspace, prices, trips, initials }: { detail: CityDetailView; workspace: TripWorkspaceView; prices: ManualPriceEntry[]; trips: { id: string; name: string }[]; initials: string }) {
  const { city } = detail;
  const code = city.countryCode;
  return (
    <>
      <StampDefs />
      <Toaster position="bottom-center" />
      <AppNav trips={trips} current={{ id: detail.tripId, name: detail.tripName }} active="cities" notifications={workspace.notifications} initials={initials} rankLocked={workspace.stage === "suggest_and_rate"} routesLocked={!(workspace.readyForRoutes || workspace.stage === "compare_routes" || workspace.stage === "approved")} />
      <main className="page pb-24 pt-28">
        <div className="mx-auto max-w-[820px]">
          <Link href={`/trips/${detail.tripId}#cities`} className="text-ink-muted hover:text-ink">← Back to {detail.tripName}</Link>
          <div className="mt-5 flex items-start justify-between gap-4">
            <div>
              <h1 className="display" style={{ fontSize: "clamp(2.5rem, 6vw, 4rem)" }}>{city.name.split(",")[0]}</h1>
              <p className="mt-3 text-ink-2">{detail.countryName ?? "Country not recorded"}</p>
              <p className="mt-3 flex flex-wrap gap-1.5">
                {city.status === "suggested" ? <span className="badge badge-olive">Suggested by {city.suggestedByName}</span> : <span className="badge">In plan</span>}
                {city.mustVisit ? <span className="badge">Must-visit</span> : null}
              </p>
            </div>
            {code ? <FlagStamp code={code} size={72} label={`Flag of ${detail.countryName}`} /> : null}
          </div>

          <section className="mt-10 border-t border-hairline pt-6" aria-labelledby="who-h">
            <h2 id="who-h" className="text-lg" style={{ fontStretch: "108%" }}>Who suggested it</h2>
            <p className="mt-2 text-ink-2">{city.suggestedByName}</p>
          </section>

          <section className="mt-8 border-t border-hairline pt-6" aria-labelledby="ans-h">
            <div className="flex items-center justify-between gap-3">
              <h2 id="ans-h" className="text-lg" style={{ fontStretch: "108%" }}>Everyone&apos;s answers</h2>
              <AnswerBar city={city} memberCount={workspace.members.length} />
            </div>
            <ul className="hairlines mt-3 border-y border-hairline">
              {workspace.members.map((m) => {
                const r = city.responders.find((x) => x.userId === m.userId);
                return (
                  <li key={m.userId} className="flex items-center justify-between py-3">
                    <span>{m.name}{m.userId === workspace.viewerId ? <span className="ml-2 text-xs text-ink-muted">You</span> : null}</span>
                    {r ? <span className="font-medium">{LABEL[r.zone]}</span> : <span className="text-ink-muted">Not answered yet</span>}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="mt-8 border-t border-hairline pt-6" aria-labelledby="ev-h">
            <h2 id="ev-h" className="text-lg" style={{ fontStretch: "108%" }}>Fixed events</h2>
            {city.fixedEvents.length === 0 ? <p className="mt-2 text-ink-2">None yet.</p> : (
              <ul className="hairlines mt-3 border-y border-hairline">
                {city.fixedEvents.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-3">
                    <span className="font-medium">{e.label}</span>
                    <span className="mono text-xs text-ink-muted">{e.date}</span>
                    {e.status === "suggested" ? <span className="badge badge-olive">Waiting for the coordinator</span> : null}
                  </li>
                ))}
              </ul>
            )}
            {workspace.trip.startDate && workspace.trip.endDate ? (
              <EventForm tripId={detail.tripId} destinationId={city.id} isCoordinator={detail.viewerRole === "coordinator"} min={workspace.trip.startDate} max={prevDay(workspace.trip.endDate)} />
            ) : null}
          </section>

          <section className="mt-8 border-t border-hairline pt-6" aria-labelledby="price-h">
            <h2 id="price-h" className="text-lg" style={{ fontStretch: "108%" }}>Prices you found</h2>
            {prices.length === 0 ? <p className="mt-2 text-ink-2">None yet. Until someone adds one, the plan uses estimates.</p> : (
              <ul className="hairlines mt-3 border-y border-hairline">
                {prices.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="font-medium">{formatMoney({ amountMinor: p.amountMinor, currency: p.currency })}</span>
                    <span>{p.category === "lodging" ? "Hotel" : "Per day"}</span>
                    {p.scope === "mine" ? <span className="badge">Only you</span> : <span className="text-ink-muted">Added by {p.authorName} on {p.addedAt.slice(0, 10)}</span>}
                    {p.checkIn && p.checkOut ? <span className="mono text-xs text-ink-muted">{p.checkIn} to {p.checkOut}</span> : null}
                    {p.canRemove ? <RemovePriceButton tripId={detail.tripId} costId={p.id} /> : null}
                  </li>
                ))}
              </ul>
            )}
            <PriceForm
              tripId={detail.tripId}
              destinationId={city.id}
              currency={workspace.trip.baseCurrency}
              min={workspace.trip.startDate}
              max={workspace.trip.endDate}
            />
          </section>

          <section className="mt-8 border-t border-hairline pt-6" aria-labelledby="route-h">
            <h2 id="route-h" className="text-lg" style={{ fontStretch: "108%" }}>In the routes</h2>
            {detail.routeImpact ? (
              <p className="mt-2 text-ink-2">
                {detail.routeImpact.included ? `The cheapest saved route spends ${detail.routeImpact.nights} ${detail.routeImpact.nights === 1 ? "night" : "nights"} here.` : "The cheapest saved route skips this city."}
              </p>
            ) : (
              <p className="mt-2 text-ink-2">No routes yet. Nights and cost impact appear once the group compares routes.</p>
            )}
          </section>
        </div>
      </main>
    </>
  );
}

function prevDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
