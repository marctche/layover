import { describe, expect, it } from "vitest";
import type { SpendClient } from "../daily-spend/claude";
import { KEY_REJECTED } from "../daily-spend/claude";
import { createLodgingProvider, lodgingRatesProblem, MAX_ROOM_USD, MIN_ROOM_USD } from "./claude";

const GOOD = { low: 45, typical: 130, high: 260, basis: { low: "private hostel room", typical: "1-bedroom Airbnb or 3-star", high: "4-star hotel" } };
const now = () => new Date("2026-12-11T12:00:00Z");
const req = { city: "Tokyo, jp", year: 2027 };

function reply(obj: unknown, wrap = false) {
  const text = wrap ? "```json\n" + JSON.stringify(obj) + "\n```" : JSON.stringify(obj);
  return { stop_reason: "end_turn", content: [{ type: "text", text: "Here you go." }, { type: "text", text }] };
}

function fake(response: unknown | (() => never)) {
  const calls: Array<Record<string, unknown>> = [];
  const client: SpendClient = {
    messages: {
      create: async (params) => {
        calls.push(params as unknown as Record<string, unknown>);
        if (typeof response === "function") return (response as () => never)();
        return response as never;
      },
    },
  };
  return { client, calls };
}

const run = async (response: unknown | (() => never), timeoutMs?: number) => createLodgingProvider({ client: fake(response).client, now, timeoutMs }).estimate(req);

describe("lodging provider", () => {
  it("returns the three USD room rates with a basis per tier, and asks without web search", async () => {
    const f = fake(reply(GOOD));
    const r = await createLodgingProvider({ client: f.client, now }).estimate(req);
    expect(r).toEqual({ status: "ok", estimate: { lowUsd: 45, typicalUsd: 130, highUsd: 260, basis: GOOD.basis, model: "claude-sonnet-5-5", fetchedAt: "2026-12-11T12:00:00.000Z" } });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]?.tools).toBeUndefined();
    expect(String(f.calls[0]?.system)).toMatch(/hostel/);
    expect(JSON.stringify(f.calls[0]?.messages)).toContain("Tokyo, jp");
  });

  it("accepts a fenced JSON reply", async () => {
    expect(await run(reply(GOOD, true))).toMatchObject({ status: "ok" });
  });

  it("rejects missing, malformed and non-positive output instead of storing zero", async () => {
    for (const bad of [{}, { ...GOOD, low: 0 }, { ...GOOD, low: -5 }, { ...GOOD, typical: "130" }, { ...GOOD, basis: { low: "x", typical: "", high: "y" } }, { low: 45, typical: 130, high: 260 }]) {
      expect(await run(reply(bad))).toEqual({ status: "missing", reason: "Claude output failed validation" });
    }
    expect(await run({ stop_reason: "end_turn", content: [{ type: "text", text: "no json here" }] })).toMatchObject({ status: "missing" });
  });

  it("rejects unordered and absurd rates", async () => {
    expect(await run(reply({ ...GOOD, low: 300, high: 100 }))).toMatchObject({ status: "missing", reason: expect.stringMatching(/not ordered/) });
    expect(await run(reply({ ...GOOD, low: 2, typical: 20, high: 40 }))).toMatchObject({ status: "missing", reason: expect.stringMatching(/believable range/) });
    expect(await run(reply({ ...GOOD, high: 9000 }))).toMatchObject({ status: "missing", reason: expect.stringMatching(/believable range/) });
    expect(await run(reply({ ...GOOD, low: 20, typical: 100, high: 400 }))).toMatchObject({ status: "missing", reason: expect.stringMatching(/too wide/) });
  });

  it("checks rates with one rule", () => {
    expect(lodgingRatesProblem(MIN_ROOM_USD, 50, MAX_ROOM_USD)).toMatch(/too wide/);
    expect(lodgingRatesProblem(50, 80, 120)).toBeNull();
  });

  it("reports a rejected key, a failed request, a bad stop and a timeout", async () => {
    expect(await run(() => { throw Object.assign(new Error("no"), { status: 401 }); })).toEqual({ status: "missing", reason: `${KEY_REJECTED} (status 401)` });
    expect(await run(() => { throw new Error("boom"); })).toEqual({ status: "missing", reason: "Claude request failed" });
    expect(await run({ stop_reason: "max_tokens", content: [] })).toMatchObject({ status: "missing", reason: "Claude stopped with max_tokens" });
    const never = new Promise<never>(() => undefined);
    expect(await run(() => never as never, 5)).toMatchObject({ status: "missing", reason: expect.stringMatching(/^timed out/) });
  });
});
