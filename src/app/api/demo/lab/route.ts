import { NextResponse } from "next/server";
import { z } from "zod";
import { demoLabOutcome } from "@/demo/lab";
import { readDemoState } from "@/demo/page";

// One Lab ask on the demo fixture, priced by the real engine. Reads the demo cookie, writes nothing.
const body = z
  .object({
    routeId: z.string().min(1).max(600),
    routeN: z.number().int().min(1).max(10),
    stops: z.array(z.object({ cityId: z.string().min(1).max(64), nights: z.number().int().min(1).max(60) }).strict()).min(1).max(8),
    edits: z.array(z.record(z.string(), z.unknown())).max(8).optional(),
    text: z.string().max(200).optional(),
  })
  .strict();

export async function POST(request: Request) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "That change could not be read." }, { status: 400 });
  const state = await readDemoState();
  const out = demoLabOutcome(state, state.who, { routeId: parsed.data.routeId, routeN: parsed.data.routeN, stops: parsed.data.stops, edits: parsed.data.edits as never, text: parsed.data.text });
  return NextResponse.json(out);
}
