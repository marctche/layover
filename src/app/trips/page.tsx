import { Suspense } from "react";
import { requireReadyUser } from "@/app/_lib/request";
import { initialsOf, getAppHomeView } from "@/server";
import { HomeScreen } from "./_components/home-screen";

export const metadata = { title: "Your trips | Layover" };

export default function TripsPage() {
  return (
    <Suspense fallback={<main className="page py-28 text-ink-muted">Loading...</main>}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const { store, displayName } = await requireReadyUser("/trips");
  const { cards } = await getAppHomeView(store);
  return <HomeScreen cards={cards} initials={initialsOf(displayName)} />;
}
