import { NextResponse } from "next/server";
import { requestOrigin } from "@/app/_lib/request";
import { createInvite, createRequestServices } from "@/server";
import { failure } from "../../../respond";

// Coordinator only (createInvite enforces it). Tokens are stored hashed, so an earlier link cannot
// be shown again: each call makes a new multi-use invite, valid for the default 14 days. The trip id
// comes from the path and is checked against the session; the body is not read.
export async function POST(_request: Request, ctx: RouteContext<"/api/v11/trips/[id]/invite">) {
  const { id } = await ctx.params;
  try {
    const { store } = await createRequestServices();
    const { token, expiresAt } = await createInvite(store, { tripId: id });
    return NextResponse.json({ inviteLink: `${await requestOrigin()}/join/${token}`, expiresAt }, { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    return failure(error, "That trip could not be found.");
  }
}
