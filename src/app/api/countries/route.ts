import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { searchCountries } from "@/domain/countries/countries";
import { createRequestServices } from "@/server";

const querySchema = z.string().trim().max(60);

// Country search for the setup flow and the workspace. Searches the whole catalog: there is
// deliberately no preset "popular" list. The session is checked here as well as in the proxy.
export async function GET(request: NextRequest) {
  const { store } = await createRequestServices();
  if (!(await store.currentUserId())) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const parsed = querySchema.safeParse(request.nextUrl.searchParams.get("q") ?? "");
  if (!parsed.success) return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  return NextResponse.json({ results: searchCountries(parsed.data, 8) });
}
