import { NextResponse, type NextRequest } from "next/server";
import { createRequestServices, signOut } from "@/server";

// Ends the session on this device. POST only, so a link or image elsewhere cannot sign someone out.
export async function POST(request: NextRequest) {
  const { auth } = await createRequestServices();
  await signOut(auth);
  return NextResponse.redirect(new URL("/", request.nextUrl.origin), 303);
}
