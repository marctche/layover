import Link from "next/link";
import { signOutAction } from "@/app/actions";
import type { NotificationItem } from "@/server";

export type NavSection = "overview" | "cities" | "rank" | "routes";

interface Props {
  trips: { id: string; name: string }[];
  current?: { id: string; name: string };
  active?: NavSection | "home";
  notifications: NotificationItem[];
  initials: string;
  /** Routes unlock once the group is ranking or comparing. Shown with a lock until then. */
  routesLocked?: boolean;
  rankLocked?: boolean;
}

const link = "rounded-lg px-2.5 py-1.5 text-[0.8125rem] transition-colors";

/**
 * The floating navigation pill: wordmark, trip switcher, section links, one quiet notification
 * dot, and the avatar menu. Dropdowns are native details elements, so they work without script.
 */
export function AppNav({ trips, current, active, notifications, initials, routesLocked = true, rankLocked = false }: Props) {
  const base = current ? `/trips/${current.id}` : "/trips";
  const item = (name: NavSection, label: string, href: string, locked?: boolean) =>
    locked ? (
      <span key={name} className={`${link} hidden items-center gap-1 text-ink-muted min-[540px]:inline-flex`} title="Unlocks once the group has ranked">
        {label}
        <svg width="11" height="11" viewBox="0 0 16 16" aria-label="Locked" role="img" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="3" y="7" width="10" height="7" rx="1.5" />
          <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
        </svg>
      </span>
    ) : (
      <Link
        key={name}
        href={href}
        aria-current={active === name ? "page" : undefined}
        className={`${link} hidden min-[540px]:inline-block ${active === name ? "bg-recessed font-medium" : "text-ink-muted hover:text-ink"}`}
      >
        {label}
      </Link>
    );

  return (
    <header className="pointer-events-none fixed inset-x-0 top-3 z-40 flex justify-center px-3">
      <nav
        aria-label="Primary"
        className="chrome pointer-events-auto flex h-12 w-full items-center gap-1 rounded-[14px] px-2 sm:w-[clamp(464px,34vw,520px)] sm:min-w-0"
        style={{ maxWidth: "calc(100vw - 24px)" }}
      >
        <Link href="/trips" className="px-2.5 text-[0.95rem] font-medium tracking-tight">
          Layover
        </Link>
        <span aria-hidden="true" className="h-5 w-px bg-hairline" />

        {current ? (
          <details className="relative">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-lg px-2.5 py-1.5 text-[0.8125rem] font-medium hover:bg-recessed [&::-webkit-details-marker]:hidden">
              <span className="max-w-[9rem] truncate">{current.name}</span>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M2 4l3-2 3 2M2 6l3 2 3-2" />
              </svg>
            </summary>
            <ul className="popover absolute left-0 top-full mt-2 min-w-[14rem] p-1.5">
              {trips.map((t) => (
                <li key={t.id}>
                  <Link href={`/trips/${t.id}`} className="block rounded-md px-2.5 py-2 hover:bg-recessed" aria-current={t.id === current.id ? "true" : undefined}>
                    {t.name}
                  </Link>
                </li>
              ))}
              <li className="mt-1 border-t border-hairline pt-1">
                <Link href="/trips" className="block rounded-md px-2.5 py-2 hover:bg-recessed">All trips</Link>
              </li>
            </ul>
          </details>
        ) : (
          <Link href="/trips" aria-current={active === "home" ? "page" : undefined} className={`${link} ${active === "home" ? "bg-recessed font-medium" : ""}`}>
            All trips
          </Link>
        )}

        <div className="ml-auto flex items-center gap-0.5">
          {current ? (
            <>
              {item("overview", "Overview", base)}
              {item("cities", "Cities", `${base}#cities`)}
              {item("rank", "Rank", `${base}/rank`, rankLocked)}
              {item("routes", "Routes", `${base}/routes`, routesLocked)}
            </>
          ) : null}

          <details className="relative">
            <summary
              aria-label={notifications.length > 0 ? `Notifications, ${notifications.length} waiting on you` : "Notifications"}
              className="relative grid h-8 w-8 cursor-pointer list-none place-items-center rounded-lg hover:bg-recessed [&::-webkit-details-marker]:hidden"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3">
                <path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3zM6.5 14a1.5 1.5 0 0 0 3 0" />
              </svg>
              {notifications.length > 0 ? <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-olive" /> : null}
            </summary>
            <div className="popover absolute right-0 top-full mt-2 w-64 p-2">
              {notifications.length === 0 ? (
                <p className="px-2 py-2 text-ink-muted">Nothing is waiting on you.</p>
              ) : (
                <ul>
                  {notifications.map((n) => (
                    <li key={n.kind}>
                      <Link href={n.href} className="flex items-center gap-2 rounded-md px-2 py-2 hover:bg-recessed">
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-olive" />
                        {n.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>

          <details className="relative">
            <summary
              aria-label="Account"
              className="grid h-8 w-8 cursor-pointer list-none place-items-center rounded-full bg-[oklch(0.93_0.04_250)] text-xs font-semibold [&::-webkit-details-marker]:hidden"
            >
              {initials}
            </summary>
            <div className="popover absolute right-0 top-full mt-2 w-44 p-1.5">
              <form action={signOutAction}>
                <button type="submit" className="w-full rounded-md px-2.5 py-2 text-left hover:bg-recessed">
                  Sign out
                </button>
              </form>
            </div>
          </details>
        </div>
      </nav>
    </header>
  );
}
