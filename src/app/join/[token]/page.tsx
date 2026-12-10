import { redirect } from "next/navigation";
import { Suspense } from "react";
import { InviteProblem } from "@/app/_components/invite-problem";
import { SignInOptions } from "@/app/_components/sign-in-options";
import { createRequestServices, getSessionState, previewInvite } from "@/server";

export const metadata = { title: "Join a trip | Layover" };

export default function JoinPage({ params }: PageProps<"/join/[token]">) {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-sm px-4 py-16 text-ink-muted">Loading...</main>}>
      <Join params={params} />
    </Suspense>
  );
}

async function Join({ params }: { params: PageProps<"/join/[token]">["params"] }) {
  const { token } = await params;
  const { store } = await createRequestServices();

  // The proxy has already stored the token in the pending-invite cookie. Someone who is
  // signed in sees the confirmation page. Opening a link never joins a trip by itself.
  if ((await getSessionState(store)).state !== "signed_out") redirect("/join/confirm");

  const preview = await previewInvite(store, { token });
  if (!preview) return <InviteProblem />;

  return (
    <main className="mx-auto w-full max-w-sm px-4 py-20">
      <InvitePostcard preview={preview} />
      <p className="mt-4 text-ink-2">You will confirm before joining. Nothing happens until you do.</p>
      <div className="mt-6">
        <p className="mb-3 font-medium">Sign in to continue</p>
        <SignInOptions next="/trips" />
      </div>
    </main>
  );
}

function InvitePostcard({ preview }: { preview: { tripName: string; inviterName: string; memberCount: number; startDate: string | null; endDate: string | null; departureAirport: string | null } }) {
  return (
    <div className="postcard p-6">
      <p className="label">{preview.inviterName ? `${preview.inviterName} invited you to` : "You are invited to"}</p>
      <h1 className="title mt-1" style={{ fontSize: "1.75rem" }}>{preview.tripName}</h1>
      <p className="mt-3 text-ink-2">{preview.startDate && preview.endDate ? `${preview.startDate} to ${preview.endDate}` : "Dates open"}</p>
      {preview.departureAirport ? <p className="mt-0.5 text-ink-2">Flies out of <span className="mono font-semibold text-ink">{preview.departureAirport}</span></p> : null}
      <p className="mono mt-3 border-t border-hairline pt-3 text-xs text-ink-muted">{preview.memberCount} {preview.memberCount === 1 ? "traveler" : "travelers"}</p>
    </div>
  );
}
