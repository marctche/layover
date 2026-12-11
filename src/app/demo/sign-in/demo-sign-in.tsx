"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

const HOME = "/demo/home";

/** The look of the real sign-in options (Google first, email as the quiet alternative). Nothing is sent anywhere. */
export function DemoSignInOptions() {
  const router = useRouter();
  const [email, setEmail] = useState(false);
  const go = (e: FormEvent) => {
    e.preventDefault();
    router.push(HOME);
  };
  return (
    <div className="space-y-5">
      <form onSubmit={go}>
        <button type="submit" className="btn btn-primary w-full">
          Continue with Google
        </button>
      </form>
      <div className="text-center">
        {email ? (
          <form onSubmit={go} className="space-y-3 text-left" noValidate>
            <label className="block text-sm font-medium" htmlFor="email">
              Email address
            </label>
            <input id="email" name="email" type="email" autoComplete="email" className="field" />
            <button type="submit" className="btn btn-primary w-full">
              Email me a code
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setEmail(true)} className="text-sm text-zinc-600 underline dark:text-zinc-400">
            Use email instead
          </button>
        )}
      </div>
    </div>
  );
}
