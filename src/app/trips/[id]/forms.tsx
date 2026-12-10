"use client";

import { useActionState, useState } from "react";
import { initialFormState, type FormState } from "@/app/_lib/form-state";
import { createInviteAction, removeMemberAction, revokeInviteAction } from "./actions";

const inputClass = "field";
const primaryButton = "btn btn-outline btn-sm";
const linkButton = "btn btn-ghost btn-sm";

function ErrorText({ state }: { state: FormState }) {
  return state.error ? (
    <p role="alert" className="mt-1 text-sm text-[var(--danger)]">
      {state.error}
    </p>
  ) : null;
}

export function CreateInviteForm({ tripId }: { tripId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createInviteAction, initialFormState);
  const [copied, setCopied] = useState(false);

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div>
      <form action={action}>
        <input type="hidden" name="tripId" value={tripId} />
        <button type="submit" disabled={pending} className={primaryButton}>
          Create invite link
        </button>
        <ErrorText state={state} />
      </form>
      {state.inviteLink ? (
        <div className="postcard mt-3 p-4">
          <label htmlFor="invite-link" className="block text-sm font-medium">
            New invite link
          </label>
          <input id="invite-link" readOnly value={state.inviteLink} className={`${inputClass} mt-1`} />
          <div className="mt-2 flex items-center gap-3">
            <button type="button" onClick={() => copy(state.inviteLink ?? "")} className={primaryButton}>
              Copy link
            </button>
            {copied ? <span role="status" className="text-sm">Copied.</span> : null}
          </div>
          <p className="mt-2 text-sm text-ink-muted">
            Copy it now. For safety only a hash is stored, so this link cannot be shown again.
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function RevokeInviteButton({ tripId, inviteId }: { tripId: string; inviteId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(revokeInviteAction, initialFormState);
  return (
    <form action={action}>
      <input type="hidden" name="tripId" value={tripId} />
      <input type="hidden" name="inviteId" value={inviteId} />
      <button type="submit" disabled={pending} className={linkButton}>
        Revoke
      </button>
      <ErrorText state={state} />
    </form>
  );
}

export function RemoveMemberButton({
  tripId,
  userId,
  name,
}: {
  tripId: string;
  userId: string;
  name: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(removeMemberAction, initialFormState);
  return (
    <form action={action}>
      <input type="hidden" name="tripId" value={tripId} />
      <input type="hidden" name="userId" value={userId} />
      <button type="submit" disabled={pending} aria-label={`Remove ${name}`} className={linkButton}>
        Remove
      </button>
      <ErrorText state={state} />
    </form>
  );
}
