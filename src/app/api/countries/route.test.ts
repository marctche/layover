import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

let userId: string | null;

vi.mock("@/server/supabase-store", () => ({
  createRequestServices: async () => ({ store: { currentUserId: async () => userId }, auth: {} }),
}));

const { GET } = await import("./route");
const call = (query: string) => GET(new NextRequest(`https://app.example/api/countries${query}`));

beforeEach(() => {
  userId = "11111111-1111-4111-8111-111111111111";
});

describe("GET /api/countries", () => {
  it("returns 401 without a signed-in user", async () => {
    userId = null;
    expect((await call("?q=jap")).status).toBe(401);
  });

  it("finds Japan and returns nothing for an empty query", async () => {
    const { results } = (await (await call("?q=jap")).json()) as { results: { code: string; name: string }[] };
    expect(results).toEqual([{ code: "JP", name: "Japan" }]);
    expect(await (await call("")).json()).toEqual({ results: [] });
  });

  it("rejects a query over 60 characters", async () => {
    expect((await call(`?q=${"a".repeat(61)}`)).status).toBe(400);
  });
});
