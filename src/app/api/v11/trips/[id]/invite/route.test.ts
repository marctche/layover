import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "@/server/store";

const tripId = randomUUID();
let store: Partial<Store>;
let role: "coordinator" | "member" | null;
let userId: string | null;

vi.mock("@/server/supabase-store", () => ({
  createRequestServices: async () => ({ store, auth: {} }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "app.example", "x-forwarded-proto": "https" }),
}));

const { POST } = await import("./route");
const call = (id: string = tripId) => POST(new Request("https://app.example/x", { method: "POST" }), { params: Promise.resolve({ id }) } as never);

beforeEach(() => {
  role = "coordinator";
  userId = randomUUID();
  store = {
    currentUserId: async () => userId,
    getRole: async () => role,
    insertInvite: vi.fn(async (i) => ({ id: randomUUID(), tripId: i.tripId, expiresAt: i.expiresAt, revokedAt: null })),
  };
});

describe("POST /api/v11/trips/[id]/invite", () => {
  it("gives the coordinator a /join/ link on this origin", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    const { inviteLink } = await res.json();
    expect(inviteLink).toMatch(/^https:\/\/app\.example\/join\/[A-Za-z0-9_-]{43}$/);
    expect(store.insertInvite).toHaveBeenCalledTimes(1);
  });

  it("refuses a plain member and creates nothing", async () => {
    role = "member";
    expect((await call()).status).toBe(403);
    expect(store.insertInvite).not.toHaveBeenCalled();
  });

  it("answers a non-member with not found", async () => {
    role = null;
    expect((await call()).status).toBe(404);
    expect(store.insertInvite).not.toHaveBeenCalled();
  });

  it("refuses a signed-out caller", async () => {
    userId = null;
    expect((await call()).status).toBe(401);
  });

  it("rejects a malformed trip id", async () => {
    expect((await call("nope")).status).toBe(400);
  });
});
