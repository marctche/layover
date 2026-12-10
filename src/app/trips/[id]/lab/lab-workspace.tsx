"use client";

import { useState, useTransition } from "react";
import { FlagStamp } from "@/components/flag-stamp";
import type { RouteDiff } from "@/domain/engine/diff";
import type { LabEdit } from "@/domain/engine/lab-edits";
import { formatDateSpan, formatDuration, formatNights, formatWhole } from "@/domain/format";
import { money } from "@/domain/money/money";
import type { LabCity, LabPageView, LabSuggestion, RouteView } from "@/server";
import { moneyText, sourceText } from "../routes/route-labels";
import { applyLabEditsAction } from "./actions";

interface Note {
  id: number;
  text: string;
  countryCode: string | null;
  stale: boolean;
}

const COST_ROWS = [
  { key: "international", label: "Flights in and out", color: "oklch(0.45 0.07 250)" },
  { key: "intercity", label: "Between cities", color: "oklch(0.6 0.09 160)" },
  { key: "lodging", label: "Lodging", color: "oklch(0.7 0.1 75)" },
  { key: "daily", label: "Daily spend", color: "oklch(0.62 0.1 20)" },
] as const;

const signed = (minor: number, currency: string) =>
  minor === 0 ? "No change" : `${minor < 0 ? "-" : "+"}${formatWhole(money(minor, currency))}`;
const signedTime = (m: number) => (m === 0 ? "No change" : `${m < 0 ? "-" : "+"}${formatDuration(m)}`);

/**
 * The private Lab. This component holds the edit state in the browser; every change is sent to the
 * server as a batch of edits against the stops on screen, and the state only moves when the server
 * accepts it. A refused change leaves everything as it was and says why. Nothing is saved.
 */
export function LabWorkspace({ tripId, routeId, view }: { tripId: string; routeId: string; view: LabPageView }) {
  const baseline = view.baseline as RouteView;
  const cityById = new Map(view.cities.map((c) => [c.id, c]));
  const [current, setCurrent] = useState<RouteView>(baseline);
  const [diff, setDiff] = useState<RouteDiff | null>(null);
  const [suggestions, setSuggestions] = useState<LabSuggestion[]>(view.suggestions);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState<Note | null>(null);
  const [readout, setReadout] = useState(false);
  const [rejection, setRejection] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [addId, setAddId] = useState("");
  const [status, setStatus] = useState("");
  const [pending, start] = useTransition();

  const stops = current.stops;
  const baselineIndex = new Map(baseline.stops.map((s, i) => [s.cityId, i]));
  const ghosts = baseline.stops.filter((s) => !stops.some((t) => t.cityId === s.cityId));
  const addable = view.cities.filter((c) => !stops.some((s) => s.cityId === c.id) && !ghosts.some((g) => g.cityId === c.id));
  const changed = diff !== null;

  const run = (edits: LabEdit[], asAsk: boolean) => {
    setRejection(null);
    start(async () => {
      const res = await applyLabEditsAction(tripId, routeId, stops.map((s) => ({ cityId: s.cityId, nights: s.nights })), edits);
      if (!res.ok) {
        setRejection(res.reasons);
        setStatus(`Not applied. ${res.reasons.join(" ")}`);
        return;
      }
      setCurrent({ ...res.evaluation, labels: baseline.labels });
      setDiff(res.diff);
      setSuggestions(res.suggestions);
      setPicked([]);
      if (asAsk && res.note) {
        const first = edits[0];
        setNote({ id: Date.now(), text: res.note, countryCode: first ? (cityById.get(first.cityId)?.countryCode ?? null) : null, stale: false });
        setStatus(res.note);
      } else {
        setNote((n) => (n ? { ...n, stale: true } : n));
        setStatus("Updated.");
      }
    });
  };

  const reset = () => {
    setCurrent(baseline);
    setDiff(null);
    setSuggestions(view.suggestions);
    setPicked([]);
    setNote(null);
    setRejection(null);
    setReadout(false);
    setStatus("Back to the original route.");
  };

  const apply = () => {
    const chosen = suggestions.filter((s) => picked.includes(s.id));
    if (chosen.length > 0) run(chosen.flatMap((s) => s.edits), true);
  };

  const move = (cityId: string, to: number) => run([{ type: "move", cityId, toIndex: to }], false);
  const nightsOf = (c: LabCity | undefined, n: number) => ({ min: c?.minNights ?? 1, max: c?.maxNights ?? 60, n });

  return (
    <div className="mt-8 grid gap-10 min-[1000px]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <p className="sr-only" role="status" aria-live="polite">{status}</p>

      <div className="min-w-0">
        <section aria-labelledby="ask-h">
          <h2 id="ask-h" className="text-base font-medium" style={{ fontStretch: "108%" }}>Try a change</h2>
          <p className="mt-1 text-ink-muted">Pick one or more, then apply. Only changes the dates allow are offered.</p>
          {suggestions.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Suggested changes">
              {suggestions.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className="lab-chip"
                    aria-pressed={picked.includes(s.id)}
                    disabled={pending}
                    onClick={() => setPicked((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id]))}
                  >
                    {s.label}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-ink-muted">No single change fits the dates from here.</p>
          )}
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn btn-primary btn-sm" disabled={pending || picked.length === 0} onClick={apply}>
              Apply{picked.length > 1 ? ` ${picked.length} changes` : ""}
            </button>
            {picked.length > 0 ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked([])}>Clear</button> : null}
          </div>

          {rejection ? (
            <div className="mt-3 flex items-start justify-between gap-3" role="alert">
              <ul className="flex flex-wrap gap-2">
                {rejection.map((r) => (
                  <li key={r} className="lab-chip is-blocked h-auto min-h-8 whitespace-normal py-1.5">{r}</li>
                ))}
              </ul>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRejection(null)}>Dismiss</button>
            </div>
          ) : null}

          {note ? (
            <div className="mt-4" key={note.id}>
              <button
                type="button"
                className={`lab-note is-new ${note.stale ? "is-stale" : ""}`}
                aria-expanded={readout}
                aria-controls="lab-readout"
                onClick={() => setReadout((v) => !v)}
              >
                {note.countryCode ? <FlagStamp code={note.countryCode} size={36} label="" /> : null}
                <span className="min-w-0 flex-1">{note.text}</span>
                {note.stale ? <span className="badge">Out of date</span> : null}
                <span aria-hidden="true" className="text-ink-muted">{readout ? "Hide" : "Compare"}</span>
              </button>
            </div>
          ) : null}
        </section>

        {readout ? <Readout baseline={baseline} current={current} diff={diff} view={view} /> : null}

        <section className="mt-10" aria-labelledby="stops-h">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="stops-h" className="headline">Stops</h2>
            <p className="text-ink-muted">Drag to reorder, or use the arrows.</p>
          </div>
          <ol className="mt-3 border-t border-hairline">
            {stops.map((s, i) => {
              const city = cityById.get(s.cityId);
              const bounds = nightsOf(city, s.nights);
              const leg = i > 0 ? current.legs[i - 1] : null;
              return (
                <li
                  key={s.cityId}
                  draggable={!pending}
                  onDragStart={() => setDragging(s.cityId)}
                  onDragEnd={() => setDragging(null)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragging && dragging !== s.cityId) move(dragging, i);
                    setDragging(null);
                  }}
                  className={dragging === s.cityId ? "is-dragging" : undefined}
                >
                  {leg ? (
                    <p className="flex flex-wrap items-center gap-2 border-b border-hairline py-2 pl-[52px] text-xs text-ink-muted">
                      <span>{leg.mode === "train" ? "Train" : leg.mode === "bus" ? "Bus" : "Flight"} from {leg.fromName}, {formatDuration(leg.minutes)}</span>
                      {leg.estimated ? <span className="badge">Estimate</span> : null}
                      {leg.longTravelDay ? <span className="badge">Long travel day</span> : null}
                    </p>
                  ) : null}
                  <div className="lab-stop" style={{ cursor: pending ? "default" : "grab" }}>
                    {city?.countryCode ? <FlagStamp code={city.countryCode} size={40} label="" /> : <span className="w-10" />}
                    <span className="min-w-0 flex-1">
                      <span className="lab-stop-name block font-medium">{s.name}</span>
                      <span className="block text-xs text-ink-muted">
                        {formatDateSpan(s.checkIn, s.checkOut)}
                        {city?.requiredReason ? `, ${city.requiredReason}` : ""}
                      </span>
                    </span>
                    <span className="stepper" role="group" aria-label={`Nights in ${s.name}`}>
                      <button type="button" className="btn btn-outline btn-icon" aria-label={`One fewer night in ${s.name}`} disabled={pending || s.nights <= bounds.min} onClick={() => run([{ type: "nights", cityId: s.cityId, nights: s.nights - 1 }], false)}>-</button>
                      <span className="mono min-w-[5.5ch] text-center text-xs">{formatNights(s.nights)}</span>
                      <button type="button" className="btn btn-outline btn-icon" aria-label={`One more night in ${s.name}`} disabled={pending || s.nights >= bounds.max} onClick={() => run([{ type: "nights", cityId: s.cityId, nights: s.nights + 1 }], false)}>+</button>
                    </span>
                    <button type="button" className="btn btn-outline btn-icon" aria-label={`Move ${s.name} up`} disabled={pending || i === 0} onClick={() => move(s.cityId, i - 1)}>↑</button>
                    <button type="button" className="btn btn-outline btn-icon" aria-label={`Move ${s.name} down`} disabled={pending || i === stops.length - 1} onClick={() => move(s.cityId, i + 1)}>↓</button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={pending || Boolean(city?.required)}
                      title={city?.requiredReason ?? undefined}
                      aria-label={city?.required ? `${s.name} cannot be removed: ${city.requiredReason}` : `Remove ${s.name}`}
                      onClick={() => run([{ type: "remove", cityId: s.cityId }], false)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
            {ghosts.map((g) => (
              <li key={g.cityId} className="lab-stop is-removed">
                {cityById.get(g.cityId)?.countryCode ? <FlagStamp code={cityById.get(g.cityId)!.countryCode!} size={40} label="" /> : <span className="w-10" />}
                <span className="min-w-0 flex-1">
                  <span className="lab-stop-name block font-medium">{g.name}</span>
                  <span className="block text-xs">Removed from your version</span>
                </span>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={pending}
                  onClick={() => run([{ type: "add", cityId: g.cityId, nights: g.nights, index: Math.min(baselineIndex.get(g.cityId) ?? stops.length, stops.length) }], false)}
                >
                  Restore
                </button>
              </li>
            ))}
          </ol>

          {addable.length > 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <label htmlFor="add-city" className="text-ink-2">Add a city</label>
              <select id="add-city" className="field w-auto min-w-[12rem]" value={addId} onChange={(e) => setAddId(e.target.value)} disabled={pending}>
                <option value="">Choose</option>
                {addable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={pending || addId === ""}
                onClick={() => {
                  run([{ type: "add", cityId: addId }], false);
                  setAddId("");
                }}
              >
                Add
              </button>
            </div>
          ) : null}
        </section>
      </div>

      <aside className="min-w-0 min-[1000px]:sticky min-[1000px]:top-24 min-[1000px]:self-start" aria-label="Your version">
        <Impact current={current} diff={diff} view={view} changed={changed} onReset={reset} />
      </aside>
    </div>
  );
}

function Impact({ current, diff, view, changed, onReset }: { current: RouteView; diff: RouteDiff | null; view: LabPageView; changed: boolean; onReset: () => void }) {
  const cur = current.cost;
  const total = Math.max(1, cur.total);
  return (
    <section className="postcard p-5" aria-label="Live route impact">
      <p className="label">Your dates</p>
      <p className="mt-1 text-lg" style={{ fontWeight: 400 }}>{formatDateSpan(current.startDate, current.endDate)}</p>
      <p className="text-ink-2">
        {formatNights(current.totalNights)}
        {diff && diff.nightsDelta !== 0 ? `, ${formatNights(diff.nightsDelta)} ${diff.nightsDelta < 0 ? "shorter" : "longer"}` : ""}
      </p>

      <p className="label mt-5">Your cost, about</p>
      <p className="title mt-1">{formatWhole(money(cur.total, cur.currency))} each</p>
      {diff?.viewerCost ? <p className="text-ink-2">{signed(diff.viewerCost.total.amountMinor, cur.currency)} against the original</p> : null}
      <p className="mt-1 text-xs text-ink-muted">Price source: {sourceText(current.sources) || "none"}{current.legs.some((l) => l.estimated) ? ". Estimated legs are marked." : ""}</p>

      {current.budget ? (
        <p className="private-note mt-3" role="note">
          <span>
            <span className="block font-medium text-ink">Only you can see this</span>
            {current.budget.overBudget
              ? `About ${moneyText(Math.abs(current.budget.headroomMinor), cur.currency)} over your budget.`
              : `Fits your budget with about ${moneyText(current.budget.headroomMinor, cur.currency)} to spare.`}
          </span>
        </p>
      ) : (
        <p className="mt-3 text-xs text-ink-muted">Set your budget on the trip page to see the fit here. Nobody else sees it.</p>
      )}

      <details className="mt-4 border-t border-hairline pt-3">
        <summary className="cursor-pointer font-medium">What is in this number</summary>
        <div className="stack-bar mt-3" aria-hidden="true">
          {COST_ROWS.map((r) => <span key={r.key} style={{ width: `${(cur[r.key] / total) * 100}%`, background: r.color }} />)}
        </div>
        <ul className="hairlines mt-3">
          {COST_ROWS.map((r) => (
            <li key={r.key} className="flex items-baseline justify-between gap-3 py-2">
              <span><i className="cost-dot" style={{ background: r.color }} aria-hidden="true" />{r.label}</span>
              <span className="mono text-xs">
                {r.key === "lodging" || r.key === "daily" ? (cur[r.key] === 0 ? "Not included" : moneyText(cur[r.key], cur.currency)) : moneyText(cur[r.key], cur.currency)}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-ink-muted">{view.currency}. Lodging and daily spend are not part of the price data yet.</p>
      </details>

      <div className="mt-4 flex items-center justify-between border-t border-hairline pt-3">
        <span className="text-xs text-ink-muted">{changed ? "Your version differs from the original." : "Matches the original route."}</span>
        <button type="button" className="btn btn-outline btn-sm" disabled={!changed} onClick={onReset}>Reset</button>
      </div>
    </section>
  );
}

function Readout({ baseline, current, diff, view }: { baseline: RouteView; current: RouteView; diff: RouteDiff | null; view: LabPageView }) {
  const cur = current.cost.currency;
  const rows: { k: string; a: string; b: string; d: string }[] = [
    { k: "Cost per person", a: `about ${formatWhole(money(baseline.cost.total, cur))}`, b: `about ${formatWhole(money(current.cost.total, cur))}`, d: signed(diff?.viewerCost?.total.amountMinor ?? 0, cur) },
    { k: "Time in transit", a: formatDuration(baseline.travelMinutes), b: formatDuration(current.travelMinutes), d: signedTime(diff?.travelMinutesDelta ?? 0) },
    { k: "Nights", a: String(baseline.totalNights), b: String(current.totalNights), d: diff && diff.nightsDelta !== 0 ? `${diff.nightsDelta > 0 ? "+" : "-"}${Math.abs(diff.nightsDelta)}` : "No change" },
  ];
  if (diff?.viewerBudget) {
    rows.push({
      k: "Your budget headroom",
      a: moneyText(diff.viewerBudget.headroomBefore.amountMinor, cur),
      b: moneyText(diff.viewerBudget.headroomAfter.amountMinor, cur),
      d: signed(diff.viewerBudget.headroomDelta.amountMinor, cur),
    });
  }
  const names = new Map(view.cities.map((c) => [c.id, c.name]));
  const perCity = (diff?.nightsByCity ?? baseline.stops.map((s) => ({ cityId: s.cityId, from: s.nights, to: s.nights, delta: 0 })));
  return (
    <section id="lab-readout" className="postcard mt-4 p-5" aria-label="Original and your version">
      <h2 className="text-base font-medium" style={{ fontStretch: "108%" }}>Original and your version</h2>
      <table className="mt-3 w-full text-left">
        <thead>
          <tr className="text-xs text-ink-muted">
            <th scope="col" className="py-1 font-normal">Measure</th>
            <th scope="col" className="py-1 font-normal">Original</th>
            <th scope="col" className="py-1 font-normal">Yours</th>
            <th scope="col" className="py-1 font-normal">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.k} className="border-t border-hairline">
              <th scope="row" className="py-2 font-normal">{r.k}</th>
              <td className="mono py-2 text-xs">{r.a}</td>
              <td className="mono py-2 text-xs">{r.b}</td>
              <td className="py-2">{r.d}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-ink-muted">Nights per city</p>
      <p className="mt-1">
        {perCity.map((c) => `${names.get(c.cityId) ?? c.cityId} ${c.from === c.to ? c.to : `${c.from} to ${c.to}`}`).join(", ")}
      </p>
      {diff?.order.changed ? <p className="mt-2 text-ink-2">The order changed.</p> : null}
    </section>
  );
}
