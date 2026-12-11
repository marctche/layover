"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PENDING_INVITE_COOKIE, createRequestServices, resolvePostSignIn, ServiceError, setDisplayName } from "@/server";

export interface WelcomeState {
  error?: string;
}

export async function saveNameAction(_prev: WelcomeState, formData: FormData): Promise<WelcomeState> {
  const name = formData.get("displayName");
  const next = formData.get("next");
  try {
    const { store } = await createRequestServices();
    await setDisplayName(store, { displayName: typeof name === "string" ? name : "" });
  } catch (error) {
    if (!(error instanceof ServiceError)) throw error;
    if (error.code === "unauthenticated") redirect("/sign-in");
    if (error.code === "invalid_input") return { error: "Enter a name between 1 and 80 characters." };
    return { error: "We could not save your name. Try again." };
  }
  // Decide the destination here: a server action redirecting to the GET-only /auth/continue is
  // re-requested with POST and gets a 405. Same rule as /auth/continue: this never joins a trip.
  const jar = await cookies();
  const { store } = await createRequestServices();
  const { path, clearPending } = await resolvePostSignIn(store, typeof next === "string" ? next : undefined, jar.get(PENDING_INVITE_COOKIE)?.value);
  if (clearPending) jar.set(PENDING_INVITE_COOKIE, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax" });
  redirect(path);
}
