import { NextResponse, type NextRequest } from "next/server";
import { PENDING_INVITE_COOKIE, createRequestServices, resolvePostSignIn } from "@/server";

// Where every sign-in ends. Verifies the user, asks for a name if there is none, and sends
// anyone holding a pending invite to the confirmation page. This route never joins a trip:
// a GET must not change state, so joining is a separate, explicit POST.
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const { store } = await createRequestServices();
  const { path, clearPending } = await resolvePostSignIn(store, searchParams.get("next"), request.cookies.get(PENDING_INVITE_COOKIE)?.value);
  const response = NextResponse.redirect(new URL(path, origin));
  if (clearPending) response.cookies.set(PENDING_INVITE_COOKIE, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax" });
  return response;
}
