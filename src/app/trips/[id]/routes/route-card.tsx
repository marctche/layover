import Link from "next/link";
import { formatDateSpan, formatDuration, formatNights } from "@/domain/format";
import { formatWhole } from "@/domain/format";
import { money } from "@/domain/money/money";
import type { RouteView } from "@/server";
import { LABEL_HINT, LABEL_TEXT, moneyText, sourceText } from "./route-labels";

const EyeOff = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3" className="mt-px shrink-0 text-ink-muted">
    <path d="M2 2l12 12M6.6 6.7a2 2 0 0 0 2.7 2.7M4 4.6C2.8 5.5 1.9 6.7 1.5 8c1 2.7 3.6 4.5 6.5 4.5 1 0 2-.2 2.8-.6M12 10.8c1-.8 1.9-1.8 2.5-2.8-1-2.7-3.6-4.5-6.5-4.5-.5 0-.9 0-1.3.1" />
  </svg>
);

/** One read-only route: the transit line, dates, the viewer's own cost and budget fit, and a templated summary. */
export function RouteCard({ route, index, tripId }: { route: RouteView; index: number; tripId: string }) {
  const { cost } = route;
  const estimatedLegs = route.legs.filter((l) => l.estimated).length;
  return (
    <li className="postcard flex flex-col p-5" aria-labelledby={`route-${index}-h`}>
      <div className="flex min-h-[22px] flex-wrap items-center justify-between gap-2">
        <h2 id={`route-${index}-h`} className="mono text-xs font-medium text-ink-muted">Route {index + 1}</h2>
        <ul className="flex flex-wrap justify-end gap-1.5" aria-label="Why this route is shown">
          {route.labels.map((l) => (
            <li key={l}>
              <span className={`badge ${l === "most_wanted" ? "badge-outline" : ""}`} title={LABEL_HINT[l]}>{LABEL_TEXT[l]}</span>
            </li>
          ))}
        </ul>
      </div>

      <ol className="rt mt-3" style={{ "--n": route.stops.length } as React.CSSProperties} aria-label={`Route ${index + 1} stops in order`}>
        {route.stops.map((s, i) => {
          const leg = route.legs[i];
          return (
            <li key={s.cityId} className={`rt-stop ${leg ? "has-next" : ""}`}>
              {leg ? (
                <span className={`rt-dur ${leg.longTravelDay ? "is-long" : ""}`}>
                  {formatDuration(leg.minutes)}
                  {leg.estimated ? " est." : ""}
                </span>
              ) : null}
              <span className="rt-dot" aria-hidden="true" />
              <span className="mt-1.5 max-w-full truncate text-[0.8125rem] font-semibold">{s.name}</span>
              <span className="text-xs text-ink-muted">{formatNights(s.nights)}</span>
              {leg ? (
                <span className="sr-only">
                  Then {formatDuration(leg.minutes)} to {leg.toName}
                  {leg.estimated ? ", estimated" : ""}
                  {leg.longTravelDay ? ", a long travel day" : ""}
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>

      <dl className="facts mt-4 border-t border-hairline">
        <div>
          <dt>Dates</dt>
          <dd>{formatDateSpan(route.startDate, route.endDate)}</dd>
        </div>
        <div>
          <dt>Your cost</dt>
          <dd>about {formatWhole(money(cost.total, cost.currency))}</dd>
        </div>
        <div>
          <dt>Price source</dt>
          <dd>{sourceText(route.sources) || "None"}{estimatedLegs > 0 ? `, ${estimatedLegs} ${estimatedLegs === 1 ? "leg" : "legs"} estimated` : ""}</dd>
        </div>
        <div>
          <dt>In transit</dt>
          <dd>{formatDuration(route.travelMinutes)}</dd>
        </div>
        {route.loveIt ? (
          <div>
            <dt>Your Love it cities</dt>
            <dd>{route.loveIt.covered} of {route.loveIt.total}</dd>
          </div>
        ) : null}
      </dl>

      {route.budget ? (
        <p className="private-note mt-3" role="note">
          <EyeOff />
          <span>
            <span className="block font-medium text-ink">Only you can see this</span>
            {route.budget.overBudget
              ? `About ${moneyText(Math.abs(route.budget.headroomMinor), cost.currency)} over your budget.`
              : `Fits your budget with about ${moneyText(route.budget.headroomMinor, cost.currency)} to spare.`}
          </span>
        </p>
      ) : null}

      <p className="mt-3 text-ink-2">{route.summary.join(" ")}</p>

      <div className="mt-auto pt-4">
        <Link href={`/trips/${tripId}/lab?route=${encodeURIComponent(route.id)}`} className="btn btn-outline btn-sm w-full">
          Try changes
        </Link>
      </div>
    </li>
  );
}
