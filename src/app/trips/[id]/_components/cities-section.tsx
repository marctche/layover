"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { FlagStamp } from "@/components/flag-stamp";
import type { AnswerZone, CityCard, CountryGroup } from "@/server";
import { reviewSuggestionAction, setCityAnswerAction, setMustVisitAction, suggestCityAction, suggestCountryAction, type ActionResult } from "../actions";

interface Props {
  tripId: string;
  viewerRole: "coordinator" | "member";
  memberCount: number;
  groups: CountryGroup[];
}

const ZONES: { zone: AnswerZone; label: string }[] = [
  { zone: "love_it", label: "Love it" },
  { zone: "sure", label: "Sure" },
  { zone: "pass", label: "Pass" },
];

function useAct() {
  const [pending, start] = useTransition();
  const act = (work: () => Promise<ActionResult>, success?: string) =>
    start(async () => {
      const res = await work();
      if (res.error) toast.error(res.error);
      else if (success) toast.success(success);
    });
  return { pending, act };
}

export function AnswerBar({ city, memberCount }: { city: CityCard; memberCount: number }) {
  const segs: string[] = [
    ...Array<string>(city.counts.love_it).fill("love_it"),
    ...Array<string>(city.counts.sure).fill("sure"),
    ...Array<string>(city.counts.pass).fill("pass"),
  ];
  while (segs.length < memberCount) segs.push("empty");
  return (
    <span
      className="answer-bar"
      role="img"
      aria-label={`${city.counts.love_it} Love it, ${city.counts.sure} Sure, ${city.counts.pass} Pass, ${Math.max(0, memberCount - city.responders.length)} waiting`}
    >
      {segs.map((s, i) => (
        <span key={i} className={`answer-seg ${s}`} />
      ))}
    </span>
  );
}

function Badges({ city }: { city: CityCard }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {city.mustVisit ? <span className="badge">Must-visit</span> : null}
      {city.fixedEvents.filter((e) => e.status === "accepted").map((e) => (
        <span key={e.id} className="badge badge-outline">Fixed: {e.label} {fmtDay(e.date)}</span>
      ))}
      {city.status === "suggested" ? (
        <span className="badge badge-olive">Suggested by {city.suggestedByName}</span>
      ) : !city.mustVisit && city.fixedEvents.length === 0 ? (
        <span className="badge">In plan</span>
      ) : null}
    </span>
  );
}

const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });

function RateButtons({ tripId, city }: { tripId: string; city: CityCard }) {
  const { pending, act } = useAct();
  const unanswered = city.myZone === null;
  return (
    <div role="group" aria-label={`Your answer for ${city.name}`} className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
      {ZONES.map(({ zone, label }) => {
        const on = city.myZone === zone;
        return (
          <button
            key={zone}
            type="button"
            aria-pressed={on}
            disabled={pending}
            onClick={() => act(() => setCityAnswerAction(tripId, city.id, zone))}
            className={`btn btn-sm ${on ? "btn-primary" : unanswered ? "btn-waiting" : "btn-outline"}`}
            style={on ? undefined : unanswered ? { fontWeight: 500 } : undefined}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

function CoordinatorControls({ tripId, city }: { tripId: string; city: CityCard }) {
  const { pending, act } = useAct();
  if (city.status === "suggested") {
    return (
      <span className="inline-flex gap-1">
        <button type="button" className="btn btn-outline btn-sm" disabled={pending} onClick={() => act(() => reviewSuggestionAction(tripId, "city", city.id, "accept"), `${city.name.split(",")[0]} is in the plan.`)}>
          Accept
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => act(() => reviewSuggestionAction(tripId, "city", city.id, "dismiss"), "Suggestion dismissed.")}>
          Dismiss
        </button>
      </span>
    );
  }
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      disabled={pending}
      aria-pressed={city.mustVisit}
      onClick={() => act(() => setMustVisitAction(tripId, city.id, !city.mustVisit), city.mustVisit ? "No longer must-visit." : "Marked must-visit.")}
    >
      {city.mustVisit ? "Remove must-visit" : "Must-visit"}
    </button>
  );
}

function CityRow({ tripId, city, memberCount, viewerRole, flash }: { tripId: string; city: CityCard; memberCount: number; viewerRole: Props["viewerRole"]; flash: boolean }) {
  return (
    <li id={`city-${city.id}`} className={`${flash ? "flash " : ""}flex flex-wrap items-center gap-x-4 gap-y-2 px-1.5 py-[15px] transition-colors hover:bg-recessed`}>
      <div className="min-w-[10rem] flex-1">
        <Link href={`/trips/${tripId}/cities/${city.id}`} className="text-[0.95rem] font-medium hover:underline">
          {city.name.split(",")[0]}
        </Link>
        <div className="mt-1"><Badges city={city} /></div>
      </div>
      <AnswerBar city={city} memberCount={memberCount} />
      <div className="flex -space-x-1">
        {city.responders.map((r) => (
          <span key={r.userId} className="avatar" title={`${r.name}: ${ZONES.find((z) => z.zone === r.zone)?.label}`} style={{ width: 22, height: 22, fontSize: 11 }}>
            {r.initials}
          </span>
        ))}
      </div>
      <RateButtons tripId={tripId} city={city} />
      {viewerRole === "coordinator" ? <CoordinatorControls tripId={tripId} city={city} /> : null}
    </li>
  );
}

function CityPostcard({ tripId, city, memberCount, viewerRole, code }: { tripId: string; city: CityCard; memberCount: number; viewerRole: Props["viewerRole"]; code: string }) {
  return (
    <li id={`city-${city.id}`} className="postcard relative flex flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Link href={`/trips/${tripId}/cities/${city.id}`} className="headline block after:absolute after:inset-0 after:content-['']" style={{ fontWeight: 200, fontSize: "1.75rem" }}>
            {city.name.split(",")[0]}
          </Link>
          <div className="mt-2"><Badges city={city} /></div>
        </div>
        {code ? <FlagStamp code={code} size={58} label="" /> : null}
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <AnswerBar city={city} memberCount={memberCount} />
        <span className="mono text-xs text-ink-muted">{city.responders.length}/{memberCount}</span>
      </div>
      <div className="relative z-10 mt-4 flex flex-wrap items-center gap-2">
        <RateButtons tripId={tripId} city={city} />
        {viewerRole === "coordinator" ? <CoordinatorControls tripId={tripId} city={city} /> : null}
      </div>
    </li>
  );
}

function SuggestCity({ tripId, group }: { tripId: string; group: CountryGroup }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<{ id: string; name: string }[] | null>(null);
  const { pending, act } = useAct();
  useEffect(() => {
    if (!open || options || !group.code) return;
    let live = true;
    fetch(`/api/cities?country=${group.code}`)
      .then((r) => (r.ok ? r.json() : { results: [] }))
      .then((d: { results: { id: string; name: string }[] }) => live && setOptions(d.results))
      .catch(() => live && setOptions([]));
    return () => {
      live = false;
    };
  }, [open, options, group.code]);

  if (!group.code) return null;
  const taken = new Set(group.cities.map((c) => c.name.split(",")[0]));
  return (
    <div className="mt-3 px-1.5">
      {!open ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>Suggest a city in {group.name}</button>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`sug-${group.code}`}>City in {group.name}</label>
          <select
            id={`sug-${group.code}`}
            className="field max-w-xs"
            defaultValue=""
            disabled={pending || !options}
            onChange={(e) => {
              const id = e.target.value;
              if (id) act(() => suggestCityAction(tripId, id), "Suggestion added. Everyone can rate it.");
              setOpen(false);
            }}
          >
            <option value="">{options ? "Choose a city" : "Loading cities..."}</option>
            {(options ?? []).filter((o) => !taken.has(o.name)).map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

export function SuggestCountry({ tripId }: { tripId: string }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ code: string; name: string }[]>([]);
  const { pending, act } = useAct();
  const seq = useRef(0);

  useEffect(() => {
    if (!query.trim()) return;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      fetch(`/api/countries?q=${encodeURIComponent(query)}`)
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((d: { results: { code: string; name: string }[] }) => mine === seq.current && setResults(d.results))
        .catch(() => undefined);
    }, 150);
    return () => clearTimeout(t);
  }, [query]);

  const shown = query.trim() ? results : [];
  return (
    <div className="relative max-w-sm">
      <label htmlFor="suggest-country" className="label mb-1 block">Suggest a country</label>
      <input id="suggest-country" className="field" placeholder="Search for a country" value={query} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
      {shown.length > 0 ? (
        <ul className="popover absolute z-10 mt-1 w-full p-1.5" role="listbox">
          {shown.map((c) => (
            <li key={c.code} role="option" aria-selected="false">
              <button
                type="button"
                disabled={pending}
                className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left hover:bg-recessed"
                onClick={() => {
                  act(() => suggestCountryAction(tripId, c.code), `${c.name} suggested.`);
                  setQuery("");
                  setResults([]);
                }}
              >
                <FlagStamp code={c.code} size={32} label="" />
                {c.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function CitiesSection({ tripId, viewerRole, memberCount, groups }: Props) {
  const [view, setView] = useState<"list" | "postcards">("postcards");
  const { pending, act } = useAct();
  const [flash, setFlash] = useState<string | null>(null);

  // The map and the next-step card link here with a hash such as #country-JP or #city-<id>.
  useEffect(() => {
    const go = () => {
      const id = window.location.hash.slice(1);
      if (!id.startsWith("country-") && !id.startsWith("city-")) return;
      document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      setFlash(id);
      setTimeout(() => setFlash(null), 1500);
    };
    window.addEventListener("hashchange", go);
    window.addEventListener("layover:focus", go);
    return () => {
      window.removeEventListener("hashchange", go);
      window.removeEventListener("layover:focus", go);
    };
  }, []);

  return (
    <section id="cities" aria-labelledby="cities-h" className="scroll-mt-24">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h2 id="cities-h" className="headline">Cities</h2>
        <div role="group" aria-label="View" className="inline-flex gap-1 rounded-lg bg-track p-1">
          {(["list", "postcards"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`h-7 rounded-md px-3 text-[0.8125rem] ${view === v ? "bg-postcard font-medium shadow-sm" : ""}`}>
              {v === "list" ? "List" : "Postcards"}
            </button>
          ))}
        </div>
      </div>

      {groups.length === 0 ? <p className="text-ink-muted">No cities yet.</p> : null}

      <div className="space-y-9">
        {groups.map((g) => (
          <div key={g.code || "other"} id={`country-${g.code || "other"}`} className={`scroll-mt-28 rounded-lg ${flash === `country-${g.code || "other"}` ? "flash" : ""}`}>
            <div className="mb-2.5 flex flex-wrap items-center gap-3">
              {g.code ? <FlagStamp code={g.code} size={40} label={`Flag of ${g.name}`} /> : null}
              <h3 className="text-base font-medium" style={{ fontStretch: "108%" }}>{g.name}</h3>
              <span className="mono text-xs text-ink-muted">{g.cities.length} {g.cities.length === 1 ? "city" : "cities"}</span>
              {g.status === "suggested" ? <span className="badge badge-olive">Suggested by {g.suggestedByName}</span> : null}
              {viewerRole === "coordinator" && g.status === "suggested" ? (
                <span className="inline-flex gap-1">
                  <button type="button" className="btn btn-outline btn-sm" disabled={pending} onClick={() => act(() => reviewSuggestionAction(tripId, "country", g.code, "accept"), `${g.name} accepted.`)}>Accept</button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => act(() => reviewSuggestionAction(tripId, "country", g.code, "dismiss"), "Suggestion dismissed.")}>Dismiss</button>
                </span>
              ) : null}
            </div>
            {view === "list" ? (
              <ul className="hairlines border-y border-hairline">
                {g.cities.map((c) => (
                  <CityRow key={c.id} tripId={tripId} city={c} memberCount={memberCount} viewerRole={viewerRole} flash={flash === `city-${c.id}`} />
                ))}
              </ul>
            ) : (
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {g.cities.map((c) => (
                  <CityPostcard key={c.id} tripId={tripId} city={c} memberCount={memberCount} viewerRole={viewerRole} code={g.code} />
                ))}
              </ul>
            )}
            {g.cities.length === 0 ? <p className="text-ink-muted">No cities yet in {g.name}.</p> : null}
            <SuggestCity tripId={tripId} group={g} />
          </div>
        ))}
      </div>

      <div className="mt-10"><SuggestCountry tripId={tripId} /></div>
    </section>
  );
}
