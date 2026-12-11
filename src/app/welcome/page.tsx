import { redirect } from "next/navigation";
import { Suspense } from "react";
import { InviteShell } from "@/app/_components/invite-shell";
import { firstParam } from "@/app/_lib/request";
import { createRequestServices, getSessionState, postSignInTarget } from "@/server";
import { NameForm } from "./name-form";

export const metadata = { title: "Welcome | Layover" };

export default function WelcomePage({ searchParams }: PageProps<"/welcome">) {
  return (
    <InviteShell>
      <div className="postcard p-6">
        <p className="label">One thing first</p>
        <h1 className="mt-1 text-[1.9rem] font-light leading-[1.1] tracking-[-0.015em]" style={{ fontStretch: "108%" }}>What should your friends call you?</h1>
        <div className="mt-6">
          <Suspense fallback={<p className="text-sm text-ink-muted">Loading...</p>}>
            <WelcomeContent searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </InviteShell>
  );
}

async function WelcomeContent({ searchParams }: { searchParams: PageProps<"/welcome">["searchParams"] }) {
  const params = await searchParams;
  const next = postSignInTarget(firstParam(params.next));
  const { store } = await createRequestServices();
  // Checked on the server: signed-out visitors sign in first, and people who already
  // have a name have nothing to do here.
  const session = await getSessionState(store);
  if (session.state === "signed_out") redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  if (session.state === "ready") redirect(`/auth/continue?next=${encodeURIComponent(next)}`);
  return <NameForm next={next} />;
}
