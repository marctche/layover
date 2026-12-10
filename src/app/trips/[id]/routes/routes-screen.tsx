import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { formatWhole } from "@/domain/format";
import { shortDate } from "@/domain/engine/evaluate";
import { money } from "@/domain/money/money";
import type { RoutesPageView } from "@/server";
import { RouteCard } from "./route-card";

const REASON_TEXT: Record<string, string> = {
  leg_unavailable: "city pairs with no service",
  leg_unpriced: "city pairs with no price and no location to estimate from",
  missing_home_leg: "routes with no priced flight from home",
  min_nights_exceeded: "orders where the minimum stays do not fit the dates",
  no_valid_allocation: "orders where nights cannot be split around the fixed events",
  over_budget: "routes over budget",
  order_locked: "orders that break a locked position",
};

const NOT_YET: Record<string, { title: string; body: string }> = {
  locked: { title: "Routes open after ranking.", body: "Keep rating cities on the trip page until the coordinator opens ranking." },
};

export function RoutesScreen({
  view,
  trips,
  initials,
}: {
  view: RoutesPageView;
  trips: { id: string; name: string }[];
  initials: string;
}) {
  const { chrome, availability: a } = view;
  const year = chrome.endDate?.slice(0, 4);
  return (
    <>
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
        <header className="max-w-[68ch]">
          <Link href={`/trips/${chrome.tripId}`} className="text-ink-muted hover:text-ink">← Back to {chrome.tripName}</Link>
          <h1 className="display mt-4" style={{ fontSize: "clamp(2.25rem, 5vw, 3.5rem)" }}>Compare routes</h1>
          {chrome.startDate && chrome.endDate ? (
            <p className="mt-3 text-ink-2">{shortDate(chrome.startDate)} to {shortDate(chrome.endDate)}{year ? `, ${year}` : ""}</p>
          ) : null}
        </header>

        {a.state === "locked" ? <Notice title={NOT_YET.locked!.title} body={NOT_YET.locked!.body} /> : null}

        {a.state === "waiting" ? (
          <Notice
            title="Waiting on rankings."
            body={`${a.waitingOn.join(", ")} ${a.waitingOn.length === 1 ? "has" : "have"} not finished ranking. Routes open when everyone has, or when the coordinator moves the group on.`}
          />
        ) : null}

        {a.state === "setup" ? (
          <Notice title="The trip needs a little more first." body={a.issues.join(" ")} />
        ) : null}

        {a.state === "no_prices" ? (
          <Notice
            title="No flight prices are saved yet."
            body="Routes are built from saved quotes. Until some are added for this trip there is nothing to price, and no number is made up."
          />
        ) : null}

        {a.state === "none" ? (
          <section className="mt-10 max-w-[68ch]" aria-labelledby="none-h">
            <h2 id="none-h" className="headline">No route fits every rule.</h2>
            {a.rejections.length > 0 ? (
              <>
                <p className="mt-3 text-ink-2">What the search ruled out:</p>
                <ul className="hairlines mt-2 border-y border-hairline">
                  {a.rejections.map((r) => (
                    <li key={r.reason} className="flex items-baseline justify-between gap-4 py-2.5">
                      <span>{REASON_TEXT[r.reason] ?? r.reason}</span>
                      <span className="mono text-ink-muted">{r.count}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {a.dropOptions.length > 0 ? (
              <>
                <h3 className="mt-8 text-base font-medium" style={{ fontStretch: "108%" }}>What dropping a city would do</h3>
                <ul className="hairlines mt-2 border-y border-hairline">
                  {a.dropOptions.map((d) => (
                    <li key={d.cityId} className="flex items-baseline justify-between gap-4 py-2.5">
                      <span>Without {d.name}</span>
                      <span className="text-ink-2">
                        {d.feasibleCount === 0
                          ? "Still no route"
                          : `${d.feasibleCount} ${d.feasibleCount === 1 ? "route fits" : "routes fit"}${d.cheapestCost !== null ? `, cheapest about ${formatWhole(money(d.cheapestCost, chrome.currency))} each` : ""}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        ) : null}

        {a.state === "ready" ? (
          <>
            <section className="mt-8 max-w-[68ch] space-y-1 text-ink-2" aria-label="How to read these numbers">
              <p>
                Costs are per person, for you.{" "}
                {a.oldestQuoteAt ? `Prices are saved quotes, the oldest from ${shortDate(a.oldestQuoteAt.slice(0, 10))}. ` : ""}
                Estimated legs are marked.{" "}
                {a.lodgingIncluded ? "" : "Lodging and daily spend are not included yet."}
              </p>
              {!a.hasBudget ? (
                <p>
                  Set your budget on the <Link href={`/trips/${chrome.tripId}`} className="underline underline-offset-4">trip page</Link> to see how each route fits. Nobody else sees it.
                </p>
              ) : null}
            </section>
            <ul className="mt-8 grid gap-6 min-[720px]:grid-cols-2 min-[1120px]:grid-cols-3">
              {a.routes.map((r, i) => (
                <RouteCard key={r.id} route={r} index={i} tripId={chrome.tripId} />
              ))}
            </ul>
          </>
        ) : null}
      </main>
    </>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="postcard mt-10 max-w-[56ch] p-5">
      <p className="title">{title}</p>
      <p className="mt-2 text-ink-2">{body}</p>
    </div>
  );
}
