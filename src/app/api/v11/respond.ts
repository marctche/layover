import { NextResponse } from "next/server";
import { ServiceError } from "@/server";

/** JSON failure for the v11 page scripts. Service errors keep their status; anything else is a 500. */
export function failure(error: unknown, invalidInput: string): NextResponse {
  if (error instanceof ServiceError) {
    const status = { unauthenticated: 401, forbidden: 403, not_found: 404, conflict: 409, invalid_input: 400 }[error.code as string] ?? 500;
    const message =
      error.code === "invalid_input"
        ? invalidInput
        : error.code === "unauthenticated"
          ? "Your session has ended. Sign in again."
          : error.code === "forbidden"
            ? error.message !== "forbidden" ? error.message : "You are not allowed to do that."
            : error.code === "not_found"
              ? "That trip or item could not be found."
              : error.code === "conflict"
                ? error.message
                : "Something went wrong. Try again.";
    return NextResponse.json({ error: message }, { status });
  }
  return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
