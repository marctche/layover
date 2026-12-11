import type { TripWorkspaceView } from "@/server";

/**
 * What the invite postcard on a trip page shows: the trip as a friend would see it on the invite
 * page. Read-only facts every member can already see. Never budgets, bands, answers or ids.
 */
export interface InviteCard {
  title: string;
  inviter: string;
  startISO: string | null;
  endISO: string | null;
  nights: number | null;
  countries: { code: string; name: string; cities: { name: string; mustVisit: boolean; events: { label: string; date: string }[] }[] }[];
  members: { name: string; initials: string }[];
  airport: string | null;
  currency: string;
}

const cityName = (n: string) => n.split(",")[0]?.trim() || n;

/** Accepted countries and cities only: suggestions are not part of the trip yet. */
export function buildInviteCard(view: TripWorkspaceView): InviteCard {
  const coordinator = view.members.find((m) => m.role === "coordinator");
  return {
    title: view.trip.name,
    inviter: coordinator?.name ?? "The coordinator",
    startISO: view.trip.startDate,
    endISO: view.trip.endDate,
    nights: view.nights,
    countries: view.countries
      .filter((g) => g.status === "accepted")
      .map((g) => ({
        code: g.code,
        name: g.name,
        cities: g.cities
          .filter((c) => c.status === "accepted")
          .map((c) => ({
            name: cityName(c.name),
            mustVisit: c.mustVisit,
            events: c.fixedEvents.filter((e) => e.status === "accepted").map((e) => ({ label: e.label, date: e.date })),
          })),
      })),
    members: view.members.map((m) => ({ name: m.name, initials: m.initials })),
    airport: view.departureAirport,
    currency: view.trip.baseCurrency,
  };
}
