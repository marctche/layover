import { NextResponse } from "next/server";
import { z } from "zod";
import { addCityCost, addManualQuote, createRequestServices, removeCityCost, removeQuote, tripAmountToMinor } from "@/server";
import { failure, readJson } from "../../../respond";

// A member's manual price from the v11 pages: a city cost (from a city) or a leg (from a route).
// The amount is a plain number typed in the trip currency. Authorship, currency and the manual
// source are set by the services; the body cannot name them.
const amount = z.string().max(20);
const scope = z.enum(["shared", "mine"]).optional();
const post = z.discriminatedUnion("target", [
  z
    .object({
      target: z.literal("city"),
      destinationId: z.uuid(),
      category: z.enum(["lodging", "daily_spend"]),
      amount,
      scope,
      checkIn: z.iso.date().nullable().optional(),
      checkOut: z.iso.date().nullable().optional(),
    })
    .strict(),
  z
    .object({
      target: z.literal("leg"),
      mode: z.enum(["flight", "train", "bus"]),
      fromDestinationId: z.uuid().nullable(),
      toDestinationId: z.uuid().nullable(),
      durationMinutes: z.number().int().min(1).max(100_000),
      amount,
      scope,
    })
    .strict(),
]);
const del = z.object({ target: z.enum(["city", "leg"]), id: z.uuid() }).strict();

export async function POST(request: Request, ctx: RouteContext<"/api/v11/trips/[id]/prices">) {
  const { id } = await ctx.params;
  const parsed = post.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "That price could not be read." }, { status: 400 });
  const body = parsed.data;
  try {
    const { store } = await createRequestServices();
    const amountMinor = await tripAmountToMinor(store, id, body.amount);
    if (body.target === "city") {
      await addCityCost(store, {
        tripId: id,
        destinationId: body.destinationId,
        category: body.category,
        amountMinor,
        ...(body.scope ? { scope: body.scope } : {}),
        checkIn: body.checkIn ?? null,
        checkOut: body.checkOut ?? null,
      });
    } else {
      const trip = await store.getTrip(id);
      await addManualQuote(store, {
        tripId: id,
        kind: "leg",
        mode: body.mode,
        fromDestinationId: body.fromDestinationId,
        toDestinationId: body.toDestinationId,
        durationMinutes: body.durationMinutes,
        amountMinor,
        currency: trip?.baseCurrency,
        ...(body.scope ? { scope: body.scope } : {}),
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error, "Check the amount and try again.");
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/v11/trips/[id]/prices">) {
  const { id } = await ctx.params;
  const parsed = del.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "That price could not be read." }, { status: 400 });
  try {
    const { store } = await createRequestServices();
    if (parsed.data.target === "city") await removeCityCost(store, { tripId: id, costId: parsed.data.id });
    else await removeQuote(store, { tripId: id, quoteId: parsed.data.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error, "That price could not be removed.");
  }
}
