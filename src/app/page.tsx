import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 px-4 py-16 text-center">
      <h1 className="display">Layover</h1>
      <p className="max-w-md text-lg text-ink-2">Collaborative group trip planning: compare routes, understand costs, decide together.</p>
      <Link href="/trips" className="btn btn-primary">Sign in</Link>
    </main>
  );
}
