import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignInOptions } from "@/app/_components/sign-in-options";
import { firstParam } from "@/app/_lib/request";
import { createRequestServices, getSessionState, safeNextPath } from "@/server";

export const metadata = { title: "Sign in | Layover" };

const ERRORS: Record<string, string> = {
  link: "That sign-in link did not work. Request a new one.",
  google: "Google sign-in is not available right now. Try email instead.",
};

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col justify-center px-[var(--page-x)] py-16 lg:px-[clamp(48px,8vw,128px)]">
        <p className="text-[0.95rem] font-medium tracking-tight">Layover</p>
        <h1 className="display mt-10" style={{ fontSize: "clamp(2.5rem, 5vw, 3.75rem)" }}>Plan trips with your group.</h1>
        <p className="mt-4 max-w-[40ch] text-ink-2">Sign in to open your trips, or to join the one a friend sent you.</p>
        <div className="mt-8 max-w-sm">
          <Suspense fallback={<p className="text-ink-muted">Loading...</p>}>
            <SignInContent searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
      <aside aria-hidden="true" className="relative m-4 hidden overflow-hidden rounded-3xl bg-vellum lg:block">
        <svg viewBox="0 0 400 600" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice">
          {Array.from({ length: 28 }, (_, r) => Array.from({ length: 19 }, (_, c) => <circle key={`${r}-${c}`} cx={12 + c * 21} cy={12 + r * 21} r="1.4" fill="oklch(0.78 0.006 85)" />))}
        </svg>
        <div className="postcard absolute bottom-10 left-10 right-10 p-6">
          <p className="label">A trip line</p>
          <p className="title mt-1">Propose, compare, decide, together.</p>
          <p className="mt-2 text-ink-2">Everyone rates the cities, ranks their favourites, and the coordinator makes the call.</p>
        </div>
      </aside>
    </main>
  );
}

async function SignInContent({ searchParams }: { searchParams: PageProps<"/sign-in">["searchParams"] }) {
  const params = await searchParams;
  const next = safeNextPath(firstParam(params.next));
  const { store } = await createRequestServices();
  if ((await getSessionState(store)).state !== "signed_out") {
    redirect(`/auth/continue?next=${encodeURIComponent(next)}`);
  }
  const error = ERRORS[firstParam(params.error) ?? ""];
  return <SignInOptions next={next} error={error} />;
}
