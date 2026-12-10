import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireReadyUser } from "@/app/_lib/request";
import { PENDING_INVITE_COOKIE, resolveInviteConfirmation } from "@/server";
import { declineInviteAction, joinTripAction } from "./actions";

export const metadata = { title: "Join a trip | Layover" };

export default function ConfirmJoinPage() {
  return (
    <main className="mx-auto w-full max-w-sm px-4 py-20">
      <Suspense fallback={<p className="text-ink-muted">Loading...</p>}>
        <Confirm />
      </Suspense>
    </main>
  );
}

// Rendering only looks: nothing here joins a trip. The buttons post to server actions.
async function Confirm() {
  const { store } = await requireReadyUser("/join/confirm");
  const pending = (await cookies()).get(PENDING_INVITE_COOKIE)?.value;
  const state = await resolveInviteConfirmation(store, pending);
  // Nothing to confirm (no invite, already a member, or a dead link): /auth/continue handles each.
  if (state.kind !== "confirm") redirect("/auth/continue");
  const { preview } = state;
  return (
    <>
      <div className="postcard p-6">
        <p className="label">{preview.inviterName ? `${preview.inviterName} invited you to` : "You are invited to"}</p>
        <h1 className="title mt-1" style={{ fontSize: "1.75rem" }}>{preview.tripName}</h1>
        <p className="mt-3 text-ink-2">{preview.startDate && preview.endDate ? `${preview.startDate} to ${preview.endDate}` : "Dates open"}</p>
        {preview.departureAirport ? <p className="mt-0.5 text-ink-2">Flies out of <span className="mono font-semibold text-ink">{preview.departureAirport}</span></p> : null}
        <p className="mono mt-3 border-t border-hairline pt-3 text-xs text-ink-muted">{preview.memberCount} {preview.memberCount === 1 ? "traveler" : "travelers"}</p>
      </div>
      <p className="mt-4 text-ink-2">Joining shares your name with the group. Next you can set your private budget: friends only ever see the range it falls in.</p>
      <div className="mt-8 space-y-3">
        <form action={joinTripAction}>
          <button
            type="submit"
            className="btn btn-primary w-full"
          >
            Join trip
          </button>
        </form>
        <form action={declineInviteAction} className="text-center">
          <button type="submit" className="text-ink-muted underline">
            Not now
          </button>
        </form>
      </div>
    </>
  );
}
