import { NextResponse } from "next/server";
import { z } from "zod";
import { createRequestServices, setCityAnswer } from "@/server";
import { failure, readJson } from "../../../respond";

// Rate a city (Love it, Sure, Pass) from the v11 trip page. The service checks membership.
const body = z.object({ destinationId: z.uuid(), zone: z.enum(["love_it", "sure", "pass"]) }).strict();

export async function POST(request: Request, ctx: RouteContext<"/api/v11/trips/[id]/answer">) {
  const { id } = await ctx.params;
  const parsed = body.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "Choose Love it, Sure or Pass." }, { status: 400 });
  try {
    const { store } = await createRequestServices();
    await setCityAnswer(store, { tripId: id, ...parsed.data });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error, "Choose Love it, Sure or Pass.");
  }
}
