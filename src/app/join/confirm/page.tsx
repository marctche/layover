import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { InviteCard } from "@/app/_components/invite-card";
import { InviteShell } from "@/app/_components/invite-shell";
import { requireReadyUser } from "@/app/_lib/request";
import { PENDING_INVITE_COOKIE, resolveInviteConfirmation } from "@/server";
import { declineInviteAction, joinTripAction } from "./actions";

export const metadata = { title: "Join a trip | Layover" };

export default function ConfirmJoinPage() {
  return (
    <InviteShell>
      <Suspense fallback={<p className="text-ink-muted">Loading...</p>}>
        <Confirm />
      </Suspense>
    </InviteShell>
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
      <InviteCard preview={preview} />
      <p className="mt-5 text-ink-2">Joining shares your name with the group. Next you can set your private budget: friends only ever see the range it falls in.</p>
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
