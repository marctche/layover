import { redirect } from "next/navigation";
import { Suspense } from "react";
import { InviteCard } from "@/app/_components/invite-card";
import { InviteProblem } from "@/app/_components/invite-problem";
import { InviteShell } from "@/app/_components/invite-shell";
import { SignInOptions } from "@/app/_components/sign-in-options";
import { createRequestServices, getSessionState, previewInvite } from "@/server";

export const metadata = { title: "Join a trip | Layover" };

export default function JoinPage({ params }: PageProps<"/join/[token]">) {
  return (
    <Suspense fallback={<InviteShell><p className="text-ink-muted">Loading...</p></InviteShell>}>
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
    <InviteShell>
      <InviteCard preview={preview} />
      <p className="mt-5 text-ink-2">You will confirm before joining. Nothing happens until you do.</p>
      <div className="mt-8">
        <h2 className="mb-3 text-lg font-light" style={{ fontStretch: "108%" }}>Sign in to continue</h2>
        <SignInOptions next="/trips" />
      </div>
    </InviteShell>
  );
}
