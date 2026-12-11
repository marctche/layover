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
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (k === "layover_pending_invite" && pending ? { value: pending } : undefined), set: jarSet }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { path });
  },
}));

const { saveNameAction } = await import("./actions");

const save = async (next?: string) => {
  const form = new FormData();
  form.set("displayName", "Sam");
  if (next !== undefined) form.set("next", next);
  try {
    await saveNameAction({}, form);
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
    setDisplayName: vi.fn(async () => undefined),
    getDisplayName: async () => "Sam",
    joinWithInvite: vi.fn(async () => tripId),
    getTripIfMember: vi.fn(async () => null),
    getInvitePreview: vi.fn(async () => ({ tripName: "Asia", inviterName: "Alex", memberCount: 3, startDate: null, endDate: null, departureAirport: null })),
  };
});

describe("saveNameAction", () => {
  it("redirects straight to the target, never to the GET-only /auth/continue", async () => {
    expect(await save("/trips/abc")).toBe("/trips/abc");
    expect(await save()).toBe("/trips");
  });

  it("sends a pending invite to the confirmation page without joining", async () => {
    pending = token;
    expect(await save("/trips")).toBe("/join/confirm");
    expect(store.joinWithInvite).not.toHaveBeenCalled();
  });

  it("clears a dead invite cookie and never joins", async () => {
    pending = "bad-token";
    expect(await save("/trips")).toBe("/invite-invalid");
    expect(jarSet).toHaveBeenCalledWith("layover_pending_invite", "", expect.objectContaining({ maxAge: 0 }));
    expect(store.joinWithInvite).not.toHaveBeenCalled();
  });
});
