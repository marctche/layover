import Link from "next/link";
import { InviteShell } from "./invite-shell";

/** The same message for every unusable link, so it reveals nothing about why. */
export function InviteProblem() {
  return (
    <InviteShell>
      <div className="postcard p-6">
        <p className="label">Invitation</p>
        <h1 className="mt-1 text-[1.9rem] font-light leading-[1.1] tracking-[-0.015em]" style={{ fontStretch: "108%" }}>This invite does not work</h1>
        <p className="mt-4 text-ink-2">This invite link has expired or was turned off. Ask the person who sent it for a new one.</p>
        <Link href="/" className="btn btn-outline mt-6 inline-flex">Back to Layover</Link>
      </div>
    </InviteShell>
  );
}
