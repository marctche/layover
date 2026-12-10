import Link from "next/link";
import { Suspense } from "react";
import { requireReadyUser } from "@/app/_lib/request";
import { SetupFlow } from "./setup-flow";

export const metadata = { title: "New trip | Layover" };

export default function NewTripPage() {
  return (
    <main className="page py-24">
      <Suspense fallback={<p className="text-ink-muted">Loading...</p>}>
        <Content />
      </Suspense>
    </main>
  );
}

async function Content() {
  await requireReadyUser("/trips/new");
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/trips" className="text-ink-muted hover:text-ink">All trips</Link>
      <h1 className="display mt-4" style={{ fontSize: "clamp(2.25rem, 5vw, 3.5rem)" }}>Plan a new trip</h1>
      <SetupFlow />
    </div>
  );
}
