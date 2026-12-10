"use client";

import { useMemo, useRef, useState } from "react";
import type { DayItem, TripWorkspaceView } from "@/server";

interface Props {
  startDate: string;
  endDate: string;
  nights: number;
  items: DayItem[];
  lines: TripWorkspaceView["routeLines"];
}

const LINE_COLORS = ["oklch(0.55 0.13 250)", "oklch(0.6 0.14 25)", "oklch(0.55 0.12 150)", "oklch(0.6 0.13 80)", "oklch(0.5 0.12 310)"];

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { timeZone: "UTC", ...o });

/**
 * A fixed day strip: the trip dates are not draggable here. Click, scrub across, or use the
 * arrow keys to pick a day; the chronological Day View below shows what is scheduled that day.
 * Country lines sit under the day boxes and appear only once a saved route exists.
 */
export function DatesSection({ startDate, endDate, nights, items, lines }: Props) {
  // The trip covers the start day through the end day inclusive.
  const days = useMemo(() => Array.from({ length: nights + 1 }, (_, i) => addDays(startDate, i)), [startDate, nights]);
  const [selected, setSelected] = useState(days[0]!);
  const down = useRef(false);

  const byDate = useMemo(() => {
    const m = new Map<string, DayItem[]>();
    for (const it of items) m.set(it.date, [...(m.get(it.date) ?? []), it]);
    return m;
  }, [items]);

  const idx = days.indexOf(selected);
  const move = (delta: number) => {
    const next = days[Math.min(days.length - 1, Math.max(0, idx + delta))]!;
    setSelected(next);
    document.getElementById(`day-${next}`)?.focus();
  };

  const colorOf = (code: string) => LINE_COLORS[[...new Set(lines.map((l) => l.countryCode))].indexOf(code) % LINE_COLORS.length]!;
  const lineFor = (day: string) => lines.find((l) => day >= l.startDate && day <= l.endDate);
  const dayItems = byDate.get(selected) ?? [];

  return (
    <section id="dates" aria-labelledby="dates-h" className="scroll-mt-24">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="dates-h" className="headline">Dates</h2>
        <p className="text-ink-muted">
          {fmt(startDate, { month: "short", day: "numeric" })} to {fmt(endDate, { month: "short", day: "numeric" })} · <span className="mono">{nights} {nights === 1 ? "night" : "nights"}</span>
        </p>
      </div>

      {lines.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-ink-2" aria-label="Countries on the route">
          {[...new Map(lines.map((l) => [l.countryCode, l])).values()].map((l) => (
            <li key={l.countryCode} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block h-[3px] w-4 rounded-full" style={{ background: colorOf(l.countryCode) }} />
              {l.countryName}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 overflow-x-auto rounded-xl border border-hairline bg-[var(--calendar)] p-3">
        <div
          role="listbox"
          aria-label="Trip days"
          className="flex min-w-max gap-1"
          onPointerUp={() => (down.current = false)}
          onPointerLeave={() => (down.current = false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              move(e.key === "ArrowRight" ? 1 : -1);
            }
          }}
        >
          {days.map((d) => {
            const line = lineFor(d);
            const hasEvent = (byDate.get(d) ?? []).some((i) => i.kind === "event");
            return (
              <div key={d} className="flex flex-col items-stretch">
                <button
                  id={`day-${d}`}
                  type="button"
                  role="option"
                  aria-selected={d === selected}
                  tabIndex={d === selected ? 0 : -1}
                  className={`day-cell ${hasEvent ? "has-event" : ""}`}
                  onPointerDown={() => {
                    down.current = true;
                    setSelected(d);
                  }}
                  onPointerEnter={() => down.current && setSelected(d)}
                >
                  <span className="mono leading-none">{fmt(d, { day: "numeric" })}</span>
                  <span className="text-[0.6875rem] leading-none text-current opacity-70">{fmt(d, { month: "short" })}</span>
                </button>
                <span aria-hidden="true" className="mt-[7px] block h-[2.5px] rounded-full" style={{ background: line ? colorOf(line.countryCode) : "transparent" }} />
              </div>
            );
          })}
        </div>
      </div>
      {lines.length === 0 ? <p className="mt-2 text-ink-muted">Country lines appear once the group has a route.</p> : null}

      <div className="mt-6" aria-live="polite">
        <p className="label mono">Day {idx + 1} of {days.length} · {fmt(selected, { weekday: "long", month: "long", day: "numeric" })}</p>
        {dayItems.length === 0 ? (
          <p className="mt-3 text-ink-2">Nothing is fixed for this day yet. Flights and transfers appear here once a route is saved.</p>
        ) : (
          <ol className="mt-3 border-l border-dashed border-hairline-strong pl-5">
            {dayItems.map((it, i) => (
              <li key={i} className="relative pb-5 last:pb-0">
                <span aria-hidden="true" className={`absolute -left-[26px] top-1 grid h-3 w-3 place-items-center rounded-full ${it.kind === "event" ? "bg-ink" : "border border-ink-muted bg-paper"}`} />
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-baseline gap-2 [&::-webkit-details-marker]:hidden">
                    <span className="badge">{it.kind === "event" ? "Fixed event" : "Transit"}</span>
                    <span className="font-medium">{it.title}</span>
                  </summary>
                  <div className="mt-2 text-ink-2">
                    {it.detail ? <p>{it.detail}</p> : null}
                    <p className="mt-1 text-ink-muted">{it.source === "route_scenario" ? "From the latest saved route. Prices are not shown here." : "Fixed by the coordinator."}</p>
                    {it.cityId ? (
                      <a href={`#city-${it.cityId}`} className="btn btn-outline btn-sm mt-2" onClick={() => setTimeout(() => window.dispatchEvent(new Event("layover:focus")), 0)}>
                        Show on map
                      </a>
                    ) : null}
                  </div>
                </details>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
