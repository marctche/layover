"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { FlagStamp } from "@/components/flag-stamp";
import { createTripSetupAction, type SetupResult } from "./actions";

interface Country {
  code: string;
  name: string;
}
interface CatalogCity {
  id: string;
  name: string;
  country: string;
}
interface Pick {
  id: string;
  name: string;
  mustVisit: boolean;
  events: { label: string; date: string }[];
}
interface Picked {
  country: Country;
  cities: Pick[];
}
interface Airport {
  iata: string;
  name: string;
  city: string;
  country: string;
}

const MAX_CITIES = 8;
const CURRENCIES = ["CAD", "USD", "EUR", "GBP", "AUD", "JPY", "CHF", "NZD", "MXN", "SGD"];

type Stage = "where" | "when" | "from";

/** Nights between two ISO dates, spelled out for display. */
const nightsLabel = (a: string, b: string) => {
  const n = Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
  return n > 0 ? `${n} ${n === 1 ? "night" : "nights"}` : null;
};

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function SetupFlow() {
  const [stage, setStage] = useState<Stage>("where");
  const [picked, setPicked] = useState<Picked[]>([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [currency, setCurrency] = useState("CAD");
  const [airport, setAirport] = useState<Airport | null>(null);
  const [name, setName] = useState("");
  const [result, setResult] = useState<SetupResult | null>(null);
  const [pending, startTransition] = useTransition();

  const cityCount = picked.reduce((n, p) => n + p.cities.length, 0);
  const whereOk = picked.length > 0 && cityCount > 0 && cityCount <= MAX_CITIES;
  const nights = startDate && endDate ? nightsLabel(startDate, endDate) : null;
  const whenOk = Boolean(nights) && (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 <= 60;
  const fromOk = Boolean(airport);

  const submit = () => {
    if (!airport) return;
    const payload = JSON.stringify({
      name: name.trim() || undefined,
      baseCurrency: currency,
      startDate,
      endDate,
      departureAirport: airport.iata,
      countries: picked.map((p) => ({
        code: p.country.code,
        cities: p.cities.map((c) => ({ catalogId: c.id, mustVisit: c.mustVisit, events: c.events })),
      })),
    });
    startTransition(async () => {
      setResult(await createTripSetupAction(payload));
    });
  };

  const tabs: { id: Stage; label: string; enabled: boolean }[] = [
    { id: "where", label: "Where", enabled: true },
    { id: "when", label: "When", enabled: whereOk },
    { id: "from", label: "From", enabled: whereOk && whenOk },
  ];

  if (result?.tripId) {
    return <InvitePostcard tripId={result.tripId} link={result.inviteLink ?? ""} picked={picked} startDate={startDate} endDate={endDate} airport={airport?.iata ?? ""} />;
  }

  return (
    <div>
      <div role="tablist" aria-label="Setup stages" className="mt-8 inline-flex gap-1 rounded-lg bg-track p-1">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={stage === t.id}
            disabled={!t.enabled}
            onClick={() => setStage(t.id)}
            className={`flex h-8 items-center gap-2 rounded-md px-3 text-[0.8125rem] disabled:cursor-not-allowed disabled:opacity-45 ${stage === t.id ? "bg-postcard font-medium shadow-sm" : ""}`}
          >
            <span className="mono text-xs text-ink-muted">{i + 1}</span>
            {t.label}
          </button>
        ))}
      </div>

      {stage === "where" ? <WhereStage picked={picked} setPicked={setPicked} cityCount={cityCount} /> : null}
      {stage === "when" ? (
        <WhenStage
          startDate={startDate}
          endDate={endDate}
          setStart={setStartDate}
          setEnd={setEndDate}
          nights={nights}
          valid={whenOk}
          currency={currency}
          setCurrency={setCurrency}
          picked={picked}
          setPicked={setPicked}
        />
      ) : null}
      {stage === "from" ? <FromStage airport={airport} setAirport={setAirport} name={name} setName={setName} /> : null}

      {result?.error ? (
        <p role="alert" className="mt-5 text-[0.875rem]" style={{ color: "var(--danger)" }}>
          {result.error}
        </p>
      ) : null}

      <div className="mt-8 flex items-center gap-3">
        {stage === "where" ? (
          <button type="button" className="btn btn-primary" disabled={!whereOk} onClick={() => setStage("when")}>
            Continue to dates
          </button>
        ) : null}
        {stage === "when" ? (
          <>
            <button type="button" className="btn btn-outline" onClick={() => setStage("where")}>Back</button>
            <button type="button" className="btn btn-primary" disabled={!whenOk} onClick={() => setStage("from")}>
              Continue to departure
            </button>
          </>
        ) : null}
        {stage === "from" ? (
          <>
            <button type="button" className="btn btn-outline" onClick={() => setStage("when")}>Back</button>
            <button type="button" className="btn btn-primary" disabled={!fromOk || pending} onClick={submit}>
              {pending ? "Creating..." : "Create the trip"}
            </button>
          </>
        ) : null}
        {stage === "where" && !whereOk ? (
          <span className="text-ink-muted">Pick a country, then at least one city.</span>
        ) : null}
      </div>
    </div>
  );
}

function WhereStage({ picked, setPicked, cityCount }: { picked: Picked[]; setPicked: (p: Picked[]) => void; cityCount: number }) {
  const [query, setQuery] = useState("");
  const q = useDebounced(query, 150);
  const [results, setResults] = useState<Country[]>([]);

  useEffect(() => {
    if (!q.trim()) return;
    let live = true;
    fetch(`/api/countries?q=${encodeURIComponent(q)}`)
      .then((r) => (r.ok ? r.json() : { results: [] }))
      .then((d: { results: Country[] }) => live && setResults(d.results))
      .catch(() => live && setResults([]));
    return () => {
      live = false;
    };
  }, [q]);

  const shown = query.trim() ? results.filter((c) => !picked.some((p) => p.country.code === c.code)) : [];

  return (
    <section aria-labelledby="where-h" className="mt-8">
      <h2 id="where-h" className="headline">Where are you going?</h2>
      <p className="mt-2 max-w-[60ch] text-ink-2">Search for any country, then choose the cities you want to compare. Routes can compare up to {MAX_CITIES} cities.</p>

      <div className="relative mt-5 max-w-md">
        <label htmlFor="country-q" className="sr-only">Search countries</label>
        <input
          id="country-q"
          className="field"
          placeholder="Search for a country"
          value={query}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
          role="combobox"
          aria-expanded={shown.length > 0}
          aria-controls="country-results"
        />
        {shown.length > 0 ? (
          <ul id="country-results" role="listbox" className="popover absolute z-10 mt-1 w-full p-1.5">
            {shown.map((c) => (
              <li key={c.code} role="option" aria-selected="false">
                <button
                  type="button"
                  className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left hover:bg-recessed"
                  onClick={() => {
                    setPicked([...picked, { country: c, cities: [] }]);
                    setQuery("");
                    setResults([]);
                  }}
                >
                  <FlagStamp code={c.code} size={32} label={`Flag of ${c.name}`} />
                  {c.name}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="mt-8">
        {picked.length === 0 ? <p className="text-ink-muted">No countries yet.</p> : null}
        <div className="hairlines">
          {picked.map((p) => (
            <CountryPicker
              key={p.country.code}
              entry={p}
              cityCount={cityCount}
              onChange={(next) => setPicked(picked.map((x) => (x.country.code === p.country.code ? next : x)))}
              onRemove={() => setPicked(picked.filter((x) => x.country.code !== p.country.code))}
            />
          ))}
        </div>
      </div>
      {picked.length > 0 ? (
        <p className="mono mt-4 text-xs text-ink-muted" aria-live="polite">{cityCount} of {MAX_CITIES} cities</p>
      ) : null}
    </section>
  );
}

function CountryPicker({ entry, cityCount, onChange, onRemove }: { entry: Picked; cityCount: number; onChange: (p: Picked) => void; onRemove: () => void }) {
  const [catalog, setCatalog] = useState<CatalogCity[] | null>(null);
  const [failed, setFailed] = useState(false);
  const code = entry.country.code;

  useEffect(() => {
    let live = true;
    fetch(`/api/cities?country=${code}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("failed"))))
      .then((d: { results: CatalogCity[] }) => live && setCatalog(d.results))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [code]);

  const has = (id: string) => entry.cities.some((c) => c.id === id);
  const toggle = (c: CatalogCity) => {
    if (has(c.id)) onChange({ ...entry, cities: entry.cities.filter((x) => x.id !== c.id) });
    else if (cityCount < MAX_CITIES) onChange({ ...entry, cities: [...entry.cities, { id: c.id, name: c.name, mustVisit: false, events: [] }] });
  };
  const setMust = (id: string, mustVisit: boolean) =>
    onChange({ ...entry, cities: entry.cities.map((c) => (c.id === id ? { ...c, mustVisit } : c)) });

  return (
    <div className="py-6">
      <div className="flex items-center gap-3">
        <FlagStamp code={code} size={40} label={`Flag of ${entry.country.name}`} />
        <h3 className="text-base font-medium" style={{ fontStretch: "108%" }}>{entry.country.name}</h3>
        <span className="mono text-xs text-ink-muted">{entry.cities.length} {entry.cities.length === 1 ? "city" : "cities"}</span>
        <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={onRemove} aria-label={`Remove ${entry.country.name}`}>
          Remove
        </button>
      </div>

      {failed ? <p className="mt-3 text-ink-muted">Cities could not be loaded. Reload to try again.</p> : null}
      {!catalog && !failed ? <p className="mt-3 text-ink-muted">Loading cities...</p> : null}
      {catalog ? (
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={`Cities in ${entry.country.name}`}>
          {catalog.map((c) => {
            const on = has(c.id);
            const full = !on && cityCount >= MAX_CITIES;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                disabled={full}
                onClick={() => toggle(c)}
                className={`btn btn-sm ${on ? "btn-primary" : "btn-outline"}`}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      ) : null}

      {entry.cities.length > 0 ? (
        <ul className="mt-4 space-y-2">
          {entry.cities.map((c) => (
            <li key={c.id} className="flex items-center gap-3 text-[0.875rem]">
              <span className="font-medium">{c.name}</span>
              <label className="flex items-center gap-1.5 text-ink-2">
                <input type="checkbox" checked={c.mustVisit} onChange={(e) => setMust(c.id, e.target.checked)} />
                Must-visit
              </label>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function WhenStage(props: {
  startDate: string;
  endDate: string;
  setStart: (v: string) => void;
  setEnd: (v: string) => void;
  nights: string | null;
  valid: boolean;
  currency: string;
  setCurrency: (v: string) => void;
  picked: Picked[];
  setPicked: (p: Picked[]) => void;
}) {
  const { startDate, endDate, picked, setPicked } = props;
  const [draft, setDraft] = useState<{ cityId: string; label: string; date: string }>({ cityId: "", label: "", date: "" });
  const allCities = useMemo(() => picked.flatMap((p) => p.cities.map((c) => ({ ...c, country: p.country }))), [picked]);

  const addEvent = () => {
    if (!draft.cityId || !draft.label.trim() || !draft.date) return;
    setPicked(
      picked.map((p) => ({
        ...p,
        cities: p.cities.map((c) => (c.id === draft.cityId ? { ...c, events: [...c.events, { label: draft.label.trim(), date: draft.date }] } : c)),
      })),
    );
    setDraft({ cityId: draft.cityId, label: "", date: "" });
  };
  const removeEvent = (cityId: string, index: number) =>
    setPicked(picked.map((p) => ({ ...p, cities: p.cities.map((c) => (c.id === cityId ? { ...c, events: c.events.filter((_, i) => i !== index) } : c)) })));

  const dateOk = (d: string) => Boolean(startDate && endDate && d >= startDate && d < endDate);
  const tooLong = startDate && endDate && !props.valid && props.nights;

  return (
    <section aria-labelledby="when-h" className="mt-8 max-w-xl">
      <h2 id="when-h" className="headline">When?</h2>
      <p className="mt-2 text-ink-2">The outer dates for the whole trip. The group works out the order inside them.</p>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="start" className="label mb-1 block">Start date</label>
          <input id="start" type="date" className="field" value={startDate} onChange={(e) => props.setStart(e.target.value)} />
        </div>
        <div>
          <label htmlFor="end" className="label mb-1 block">End date</label>
          <input id="end" type="date" className="field" value={endDate} min={startDate || undefined} onChange={(e) => props.setEnd(e.target.value)} />
        </div>
      </div>
      <p className="mono mt-3 text-[0.8125rem]" aria-live="polite">
        {props.nights ?? (startDate && endDate ? "The end date must be after the start." : "Pick both dates.")}
      </p>
      {tooLong ? <p className="mt-1 text-ink-muted">A trip can be at most 60 nights.</p> : null}

      <div className="mt-5 max-w-[10rem]">
        <label htmlFor="currency" className="label mb-1 block">Group currency</label>
        <select id="currency" className="field" value={props.currency} onChange={(e) => props.setCurrency(e.target.value)}>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>

      <div className="mt-8">
        <h3 className="text-base font-medium" style={{ fontStretch: "108%" }}>Fixed events</h3>
        <p className="mt-1 text-ink-2">A concert or a wedding that pins a city to a date. Optional.</p>
        {allCities.length > 0 ? (
          <div className="mt-3 grid grid-cols-[1fr_1fr_auto] gap-2 max-sm:grid-cols-1">
            <select aria-label="City" className="field" value={draft.cityId} onChange={(e) => setDraft({ ...draft, cityId: e.target.value })}>
              <option value="">City</option>
              {allCities.map((c) => (
                <option key={c.id} value={c.id}>{c.name}, {c.country.name}</option>
              ))}
            </select>
            <input aria-label="Event name" className="field" placeholder="Concert" maxLength={120} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            <input aria-label="Event date" type="date" className="field" min={startDate || undefined} value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
            <div className="sm:col-span-3">
              <button type="button" className="btn btn-outline btn-sm" disabled={!draft.cityId || !draft.label.trim() || !dateOk(draft.date)} onClick={addEvent}>
                Add event
              </button>
              {draft.date && !dateOk(draft.date) ? <span className="ml-3 text-ink-muted">The date must fall inside the trip, before the end date.</span> : null}
            </div>
          </div>
        ) : null}
        <ul className="hairlines mt-3">
          {allCities.flatMap((c) =>
            c.events.map((e, i) => (
              <li key={`${c.id}-${i}`} className="flex items-center gap-3 py-2.5">
                <span className="font-medium">{e.label}</span>
                <span className="text-ink-muted">{c.name}</span>
                <span className="mono text-xs text-ink-muted">{e.date}</span>
                <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={() => removeEvent(c.id, i)}>Remove</button>
              </li>
            )),
          )}
        </ul>
      </div>
    </section>
  );
}

function FromStage({ airport, setAirport, name, setName }: { airport: Airport | null; setAirport: (a: Airport | null) => void; name: string; setName: (v: string) => void }) {
  const [query, setQuery] = useState("");
  const q = useDebounced(query, 150);
  const [results, setResults] = useState<Airport[]>([]);
  const abort = useRef(0);

  const search = useCallback(async (text: string) => {
    const mine = ++abort.current;
    const r = await fetch(`/api/airports?q=${encodeURIComponent(text)}`);
    const d = (r.ok ? await r.json() : { results: [] }) as { results: Airport[] };
    if (mine === abort.current) setResults(d.results);
  }, []);

  useEffect(() => {
    if (q.trim()) search(q).catch(() => setResults([]));
  }, [q, search]);

  return (
    <section aria-labelledby="from-h" className="mt-8 max-w-xl">
      <h2 id="from-h" className="headline">Where do you fly out of?</h2>
      <p className="mt-2 text-ink-2">The group&apos;s departure airport. Friends can fly from elsewhere later.</p>
      <div className="relative mt-5 max-w-md">
        <label htmlFor="airport-q" className="sr-only">Departure airport</label>
        <input
          id="airport-q"
          className="field"
          placeholder="Search by city or airport code"
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAirport(null);
          }}
        />
        {!airport && query.trim() && results.length > 0 ? (
          <ul role="listbox" className="popover absolute z-10 mt-1 w-full p-1.5">
            {results.map((a) => (
              <li key={a.iata} role="option" aria-selected="false">
                <button
                  type="button"
                  className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left hover:bg-recessed"
                  onClick={() => {
                    setAirport(a);
                    setQuery(`${a.city} (${a.iata})`);
                    setResults([]);
                  }}
                >
                  <span className="mono w-9 font-semibold">{a.iata}</span>
                  <span className="truncate">{a.name}, {a.city}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {airport ? (
        <p className="mt-3">Flies out of <span className="mono font-semibold">{airport.iata}</span></p>
      ) : null}

      <div className="mt-8 max-w-md">
        <label htmlFor="trip-name" className="label mb-1 block">Trip name (optional)</label>
        <input id="trip-name" className="field" maxLength={120} placeholder="Named after your countries if left empty" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
    </section>
  );
}

function InvitePostcard({ tripId, link, picked, startDate, endDate, airport }: { tripId: string; link: string; picked: Picked[]; startDate: string; endDate: string; airport: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <section aria-labelledby="done-h" className="mt-10 max-w-xl">
      <h2 id="done-h" className="headline">Your trip is ready.</h2>
      <p className="mt-2 text-ink-2">Send this link to your group chat. Everyone confirms before they join.</p>
      <div className="postcard mt-6 grid grid-cols-[1fr_auto] gap-6 p-6">
        <div>
          <p className="label">Your invite</p>
          <p className="title mt-1">{picked.map((p) => p.country.name).join(", ")}</p>
          <p className="mt-2 text-ink-2">
            {startDate} to {endDate}
            {nightsLabel(startDate, endDate) ? ` · ${nightsLabel(startDate, endDate)}` : ""}
          </p>
          <p className="mt-1 text-ink-2">Flies out of <span className="mono font-semibold">{airport}</span></p>
        </div>
        <div className="flex flex-col items-end gap-2">
          {picked.slice(0, 3).map((p) => (
            <FlagStamp key={p.country.code} code={p.country.code} size={52} label={`Flag of ${p.country.name}`} />
          ))}
        </div>
      </div>
      <div className="mt-5 flex items-center gap-2">
        <input readOnly aria-label="Invite link" className="field mono text-xs" value={link} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn btn-outline" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
      </div>
      <p className="mt-2 text-ink-muted">This link works for 14 days. You can revoke it from the trip.</p>
      <div className="mt-6">
        <Link href={`/trips/${tripId}`} className="btn btn-primary">See the trip</Link>
      </div>
    </section>
  );
}
