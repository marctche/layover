import { NextResponse } from "next/server";
import { z } from "zod";
import { createRequestServices, suggestCity } from "@/server";
import { failure, readJson } from "../../../respond";

// Suggest a catalog city from the v11 trip page. A coordinator's suggestion is accepted at once.
const body = z.object({ catalogId: z.string().regex(/^\d{1,12}$/) }).strict();

export async function POST(request: Request, ctx: RouteContext<"/api/v11/trips/[id]/suggest">) {
  const { id } = await ctx.params;
  const parsed = body.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "Choose a city from the list." }, { status: 400 });
  try {
    const { store } = await createRequestServices();
    await suggestCity(store, { tripId: id, catalogId: parsed.data.catalogId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error, "Choose a city from the list.");
  }
}
