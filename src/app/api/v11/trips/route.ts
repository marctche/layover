import { after, NextResponse } from "next/server";
import { z } from "zod";
import { requestOrigin } from "@/app/_lib/request";
import { createInvite, createRequestServices, createTripSetup, ServiceError } from "@/server";
import { startTripPricing } from "@/server/pricing-progress";
import { runTripPricing } from "@/server/pricing-run";
import { resolveCatalogId } from "@/ui/v11/catalog";
import { failure, readJson } from "../respond";

// Pricing runs in after() inside this function, so it shares the function time limit.
export const maxDuration = 300;

// Creates a trip from the v11 setup page. The page sends city names (its own catalog keys); they
// are resolved to catalog ids here, so coordinates and countries always come from our data.
// Identity and role come from the session, never from the body.
const body = z
  .object({
    name: z.string().trim().max(120).optional(),
    baseCurrency: z.string().regex(/^[A-Z]{3}$/),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    departureAirport: z.string().regex(/^[A-Z]{3}$/),
    skipVoting: z.boolean().optional(),
    countries: z
      .array(
        z.object({
          code: z.string().regex(/^[A-Z]{2}$/),
          cities: z
            .array(
              z.object({
                name: z.string().min(1).max(120),
                mustVisit: z.boolean().default(false),
                events: z.array(z.object({ label: z.string().min(1).max(120), date: z.string() })).max(10).default([]),
              }),
            )
            .max(8),
        }),
      )
      .max(12),
  })
  .strict();

export async function POST(request: Request) {
  const parsed = body.safeParse(await readJson(request));
  const fallback = "Check the setup: pick at least one city, keep the end date after the start, and choose an airport from the list.";
  if (!parsed.success) return NextResponse.json({ error: fallback }, { status: 400 });
  const input = parsed.data;
  try {
    const countries = input.countries.map((c) => ({
      code: c.code,
      cities: c.cities.map((city) => ({ catalogId: resolveCatalogId(c.code, city.name), mustVisit: city.mustVisit, events: city.events })),
    }));
    const { store } = await createRequestServices();
    const { tripId } = await createTripSetup(store, {
      name: input.name || undefined,
      baseCurrency: input.baseCurrency,
      startDate: input.startDate,
      endDate: input.endDate,
      departureAirport: input.departureAirport,
      skipVoting: input.skipVoting === true,
      countries,
    });
    const { token } = await createInvite(store, { tripId });
    // The first pricing run starts after the response is sent. It never affects trip creation.
    const userId = (await store.currentUserId()) ?? null;
    if (userId) after(() => startTripPricing({ tripId, userId }, { price: (i) => runTripPricing(i), log: (m) => console.error(m) }));
    return NextResponse.json({ tripId, inviteLink: `${await requestOrigin()}/join/${token}` });
  } catch (error) {
    // Setup validation messages are written for the user ("Choose cities from inside the countries you picked.").
    if (error instanceof ServiceError && error.code === "invalid_input" && error.message) return NextResponse.json({ error: error.message }, { status: 400 });
    return failure(error, fallback);
  }
}
