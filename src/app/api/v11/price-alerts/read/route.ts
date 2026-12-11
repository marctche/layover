import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerDb } from "@/db/server";
import { createPricingStore } from "@/server/pricing-store";
import { failure, readJson } from "../../respond";

const body = z.object({ ids: z.array(z.uuid()).min(1).max(200) }).strict();

// Marks the caller's own alerts read. Row-level security limits the update to their own rows,
// so another member's ids do nothing.
export async function POST(request: Request) {
  const parsed = body.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "Nothing to mark." }, { status: 400 });
  try {
    const db = await createServerDb();
    const { data } = await db.auth.getUser();
    if (!data.user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });
    await createPricingStore(db).markNotificationsRead(parsed.data.ids, new Date());
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error, "Nothing to mark.");
  }
}
