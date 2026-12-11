import { ACTIVITIES, CITIES, MEMBERS, DEMO_CURRENCY, EVENT, SUGGESTIONS, cityByCode, fixtureLegs, type Activity, type DemoCity, type Suggestion } from "./fixture";
import type { DemoPayload } from "./live";
import { activeCities, cityStatus, type DemoState } from "./state";

// The model behind a demo city page: nights and dates from the leading route that includes the city,
// a cost split per person, and the things to do. The page script (public/v11/demo-city.js) renders it.

export interface CityDay {
  iso: string;
  weekday: string;
  label: string;
  /** The fixed event that falls on this night, if any. */
  fixed: string | null;
}

export interface CityModel {
  city: Pick<DemoCity, "code" | "id" | "name" | "country" | "cc" | "blurb" | "hues">;
  /** Null when no route includes the city. */
  route: { n: number; checkIn: string; checkOut: string; nights: number; dates: string } | null;
  days: CityDay[];
  /** Per person, whole dollars, for the whole stay. Low, Typical, High where a spread exists. */
  cost: {
    nights: number;
    lodging: [number, number, number];
    daily: [number, number, number];
    transport: { amount: number; text: string };
    currency: string;
  };
  activities: Activity[];
  suggestions: Suggestion[];
  plans: Record<string, string[]>;
  dismissed: string[];
  neighbours: { code: string; name: string }[];
  /** Set while the city is a proposal waiting on the coordinator. */
  proposal: { by: string; coordinator: string; canAnswer: boolean } | null;
  stage: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const label = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

export function buildCityModel(code: string, state: DemoState, payload: DemoPayload): CityModel | null {
  const city = cityByCode(code);
  if (!city) return null;
  const plans = payload.plans;
  const at = plans.findIndex((p) => p.stops.some((s) => s.cityId === city.id));
  const plan = at >= 0 ? plans[at]! : null;
  const stopIdx = plan ? plan.stops.findIndex((s) => s.cityId === city.id) : -1;
  const stop = plan && stopIdx >= 0 ? plan.stops[stopIdx]! : null;
  const nights = stop ? stop.nights : city.minNights;

  const days: CityDay[] = [];
  if (stop) {
    for (let i = 0; i < stop.nights; i++) {
      const iso = addDays(stop.checkIn, i);
      const d = new Date(`${iso}T00:00:00Z`);
      days.push({ iso, weekday: WEEKDAYS[d.getUTCDay()]!, label: label(iso), fixed: city.id === EVENT.cityId && iso >= EVENT.startDate && iso <= EVENT.endDate ? EVENT.label : null });
    }
  }

  // Transport in: the leg into this city on that route, else the flight from home when it is the first stop.
  const from = stop && stopIdx > 0 ? plan!.stops[stopIdx - 1]!.cityId : "home";
  const leg = fixtureLegs().find((l) => l.from === from && l.to === city.id);
  const fromName = from === "home" ? "Toronto" : CITIES.find((c) => c.id === from)?.name ?? from;
  const transport = { amount: leg?.dollars ?? 0, text: leg ? `${leg.mode === "train" ? "Train" : "Flight"} from ${fromName}` : "No transfer on this route" };

  const scale = (t: [number, number, number]): [number, number, number] => [t[0] * nights, t[1] * nights, t[2] * nights];
  return {
    city: { code: city.code, id: city.id, name: city.name, country: city.country, cc: city.cc, blurb: city.blurb, hues: city.hues },
    route: stop ? { n: at + 1, checkIn: stop.checkIn, checkOut: stop.checkOut, nights: stop.nights, dates: `${label(stop.checkIn)} to ${label(stop.checkOut)}` } : null,
    days,
    cost: { nights, lodging: scale(city.lodging), daily: scale(city.daily), transport, currency: DEMO_CURRENCY },
    activities: ACTIVITIES[city.id] ?? [],
    suggestions: SUGGESTIONS[city.id] ?? [],
    plans: Object.fromEntries(Object.entries(state.plans).filter(([k]) => k.startsWith(`${city.id}|`))),
    dismissed: state.dismissed.filter((k) => k.startsWith(`${city.id}|`)),
    proposal: cityStatus(state, city) === "suggested" ? { by: MEMBERS.find((m) => m.id === city.proposedBy)?.name ?? "", coordinator: MEMBERS.find((m) => m.coordinator)!.name, canAnswer: !!MEMBERS.find((m) => m.id === state.who)?.coordinator } : null,
    neighbours: activeCities(state).filter((c) => c.id !== city.id).map((c) => ({ code: c.code, name: c.name })),
    stage: payload.trip.stage,
  };
}
