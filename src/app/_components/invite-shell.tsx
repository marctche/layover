import Link from "next/link";
import type { ReactNode } from "react";
import { StampDefs } from "@/components/flag-stamp";

/** The frame of every screen a friend sees on the way in: wordmark, one centred column, the shared paper ground. */
export function InviteShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="min-h-dvh px-[var(--page-x)] pb-16">
      <StampDefs />
      <header className={`mx-auto flex h-16 w-full ${wide ? "max-w-[34rem]" : "max-w-[30rem]"} items-center`}>
        <Link href="/" className="text-[0.95rem] font-medium tracking-tight">Layover</Link>
      </header>
      <div className={`mx-auto w-full ${wide ? "max-w-[34rem]" : "max-w-[30rem]"} pt-10`}>{children}</div>
    </main>
  );
}

/** A blank postage stamp with a plane, for postcards that have no country to show. */
export function PlaneStamp({ size = 58 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={Math.round((size * 50) / 66)} viewBox="0 0 66 50" style={{ filter: "drop-shadow(0 1px 1.5px oklch(0.2 0.01 85 / 0.1))", flex: "none" }}>
      <g clipPath="url(#lv-stamp-clip)">
        <rect width="66" height="50" fill="oklch(0.964 0.032 122)" />
        <g transform="translate(21 13) scale(1.1)" fill="none" stroke="oklch(0.47 0.125 125)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" />
        </g>
      </g>
      <rect x="0.5" y="0.5" width="65" height="49" fill="none" stroke="oklch(0.18 0.005 85 / 0.15)" />
    </svg>
  );
}
