import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "@/server/store";

const token = "a".repeat(43);
const tripId = randomUUID();
let store: Partial<Store>;
const jarSet = vi.fn();
let pending: string | undefined;

vi.mock("@/server/supabase-store", () => ({
  createRequestServices: async () => ({ store, auth: {} }),
}));
vi.mock("@/server/auth", async (orig) => ({ ...(await orig<typeof import("@/server/auth")>()), verifyEmailCode: vi.fn(async () => undefined) }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (k === "layover_pending_invite" && pending ? { value: pending } : undefined), set: jarSet }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { path });
  },
}));

const { verifyCodeAction } = await import("./actions");

const verify = async (next?: string) => {
  const form = new FormData();
  form.set("email", "a@b.co");
  form.set("code", "123456");
  if (next !== undefined) form.set("next", next);
  try {
    await verifyCodeAction({}, form);
  } catch (e) {
    return (e as { path?: string }).path;
  }
  return undefined;
};

beforeEach(() => {
  pending = undefined;
  jarSet.mockReset();
  store = {
    currentUserId: async () => randomUUID(),
    getDisplayName: async () => "Sam",
    joinWithInvite: vi.fn(async () => tripId),
    getTripIfMember: vi.fn(async () => null),
    getInvitePreview: vi.fn(async () => ({ tripName: "Asia", inviterName: "Alex", memberCount: 3, startDate: null, endDate: null, departureAirport: null })),
  };
});

describe("verifyCodeAction", () => {
  it("redirects straight to the target, never to the GET-only /auth/continue", async () => {
    expect(await verify("/trips")).toBe("/trips");
    expect(await verify()).toBe("/trips");
  });

  it("asks for a name when there is none", async () => {
    store.getDisplayName = async () => "";
    expect(await verify("/trips/abc")).toBe("/welcome?next=%2Ftrips%2Fabc");
  });

  it("sends a pending invite to the confirmation page without joining", async () => {
    pending = token;
    expect(await verify("/trips")).toBe("/join/confirm");
    expect(store.joinWithInvite).not.toHaveBeenCalled();
    expect(jarSet).not.toHaveBeenCalled();
  });

  it("clears a dead invite cookie and never joins", async () => {
    pending = "bad-token";
    expect(await verify("/trips")).toBe("/invite-invalid");
    expect(jarSet).toHaveBeenCalledWith("layover_pending_invite", "", expect.objectContaining({ maxAge: 0 }));
    expect(store.joinWithInvite).not.toHaveBeenCalled();
  });
});
