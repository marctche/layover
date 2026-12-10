"use client";

import { useActionState } from "react";
import { saveNameAction, type WelcomeState } from "./actions";

export function NameForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<WelcomeState, FormData>(saveNameAction, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="next" value={next} />
      <label className="block text-sm font-medium" htmlFor="displayName">
        What should your group call you?
      </label>
      <input
        id="displayName"
        name="displayName"
        type="text"
        autoComplete="nickname"
        required
        maxLength={80}
        className="field"
      />
      {state.error ? (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="btn btn-primary w-full"
      >
        {pending ? "Saving..." : "Continue"}
      </button>
    </form>
  );
}
