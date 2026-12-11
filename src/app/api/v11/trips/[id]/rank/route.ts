import { NextResponse } from "next/server";
import { z } from "zod";
import { createRequestServices, saveMyRankingBoard } from "@/server";
import { failure, readJson } from "../../../respond";

// Save the caller's three-zone ranking from the v11 rank page. The service checks membership and the stage.
const ids = z.array(z.uuid()).max(200);
const body = z.object({ loveIt: ids, sure: ids, pass: ids }).strict();

export async function POST(request: Request, ctx: RouteContext<"/api/v11/trips/[id]/rank">) {
  const { id } = await ctx.params;
  const parsed = body.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "Your ranking could not be read." }, { status: 400 });
  try {
    const { store } = await createRequestServices();
    await saveMyRankingBoard(store, { tripId: id, ...parsed.data });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error, "Your ranking could not be saved.");
  }
}
