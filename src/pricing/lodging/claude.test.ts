import { describe, expect, it } from "vitest";
import type { SpendClient } from "../daily-spend/claude";
import { KEY_REJECTED } from "../daily-spend/claude";
import { createLodgingProvider, lodgingRatesProblem, MAX_ROOM_USD, MIN_ROOM_USD } from "./claude";

const GOOD = { low: 45, typical: 130, high: 260, basis: { low: "private hostel room", typical: "1-bedroom Airbnb or 3-star", high: "4-star hotel" }, sources: ["https://www.booking.com/city/jp/tokyo.html"] };
const now = () => new Date("2026-12-11T12:00:00Z");
const req = { city: "Tokyo, jp", year: 2027, month: 4 };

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
  it("returns the three USD room rates with a basis per tier, and asks with web search for the trip month", async () => {
    const f = fake(reply(GOOD));
    const r = await createLodgingProvider({ client: f.client, now }).estimate(req);
    expect(r).toEqual({ status: "ok", estimate: { lowUsd: 45, typicalUsd: 130, highUsd: 260, basis: GOOD.basis, sources: GOOD.sources, month: 4, model: "claude-sonnet-5-5", fetchedAt: "2026-12-11T12:00:00.000Z" } });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]?.tools).toEqual([{ type: "web_search_20260318", name: "web_search", max_uses: 3 }]);
    expect(String(f.calls[0]?.system)).toMatch(/hostel/);
    expect(String(f.calls[0]?.system)).toMatch(/per room per night, not per person/);
    expect(JSON.stringify(f.calls[0]?.messages)).toContain("Tokyo, jp");
    expect(JSON.stringify(f.calls[0]?.messages)).toContain("April 2027");
  });

  it("accepts a fenced JSON reply", async () => {
    expect(await run(reply(GOOD, true))).toMatchObject({ status: "ok" });
  });

  it("rejects missing, malformed and non-positive output instead of storing zero", async () => {
    for (const bad of [{}, { ...GOOD, low: 0 }, { ...GOOD, low: -5 }, { ...GOOD, typical: "130" }, { ...GOOD, basis: { low: "x", typical: "", high: "y" } }, { low: 45, typical: 130, high: 260, basis: GOOD.basis }, { ...GOOD, sources: [] }, { ...GOOD, sources: ["not a url"] }]) {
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

  it("rejects identical tiers", async () => {
    expect(await run(reply({ ...GOOD, low: 130, typical: 130, high: 130 }))).toMatchObject({ status: "missing", reason: expect.stringMatching(/identical/) });
  });

  it("checks rates with one rule", () => {
    expect(lodgingRatesProblem(MIN_ROOM_USD, 50, MAX_ROOM_USD)).toMatch(/too wide/);
    expect(lodgingRatesProblem(50, 80, 120)).toBeNull();
    expect(lodgingRatesProblem(50, 80, 120, "Nowhereville, xx")).toBeNull();
  });

  it("reports a rejected key, a failed request, a bad stop and a timeout", async () => {
    expect(await run(() => { throw Object.assign(new Error("no"), { status: 401 }); })).toEqual({ status: "missing", reason: `${KEY_REJECTED} (status 401)` });
    expect(await run(() => { throw new Error("boom"); })).toEqual({ status: "missing", reason: "Claude request failed" });
    expect(await run({ stop_reason: "max_tokens", content: [] })).toMatchObject({ status: "missing", reason: "Claude stopped with max_tokens" });
    const never = new Promise<never>(() => undefined);
    expect(await run(() => never as never, 5)).toMatchObject({ status: "missing", reason: expect.stringMatching(/^timed out/) });
  });

  // Recorded, realistic answers (USD per room for two per night) against the same answers in the wrong unit.
  describe("sanity fixtures", () => {
    const REALISTIC: Record<string, [number, number, number]> = {
      "Tokyo, jp": [45, 125, 320],
      "Paris, fr": [70, 190, 480],
      "London, gb": [75, 200, 520],
      "New York, us": [95, 240, 600],
      "Bangkok, th": [18, 55, 190],
      "Barcelona, es": [55, 135, 330],
      "Reykjavik, is": [75, 170, 420],
      "Istanbul, tr": [30, 85, 230],
    };
    for (const [city, [low, typical, high]] of Object.entries(REALISTIC)) {
      it(`${city}: accepts the realistic answer and rejects per-person, per-stay, 10x and cents`, () => {
        expect(lodgingRatesProblem(low, typical, high, city)).toBeNull();
        const wrong: Record<string, [number, number, number]> = {
          "per person (half)": [low / 2, typical / 2, high / 2],
          "per four-night stay": [low * 4, typical * 4, high * 4],
          "10x": [low * 10, typical * 10, high * 10],
          "cents": [low * 100, typical * 100, high * 100],
        };
        for (const [what, [l, t, h]] of Object.entries(wrong)) {
          expect(lodgingRatesProblem(l, t, h, city), `${city} ${what}`).not.toBeNull();
        }
      });
    }

    it("matches the city label ignoring accents, case and country", () => {
      expect(lodgingRatesProblem(45, 130, 330, "REYKJAVÍK, Iceland")).toBeNull();
      expect(lodgingRatesProblem(45, 600, 900, "reykjavik")).not.toBeNull();
    });
  });
});

describe("lodging provider with a real web-search response shape", () => {
  const cite = [{ type: "web_search_result_location", url: "https://www.booking.com/city/jp/tokyo.html", title: "Tokyo", cited_text: "..." }];
  const multi = (parts: Array<{ text: string; citations?: unknown[] }>) => ({
    stop_reason: "end_turn",
    content: [
      { type: "text", text: "I will search for {current} Tokyo prices." },
      { type: "server_tool_use", name: "web_search", input: { query: "tokyo hotel prices april" } },
      { type: "web_search_tool_result", content: [] },
      { type: "text", text: "Found a {few} pages." },
      { type: "server_tool_use", name: "web_search", input: { query: "tokyo hostel" } },
      { type: "web_search_tool_result", content: [] },
      ...parts.map((p) => ({ type: "text", ...p })),
    ],
  });
  const json = JSON.stringify(GOOD);

  it("joins an answer split across several text blocks and ignores earlier narration", async () => {
    const a = json.slice(0, 20);
    const b = json.slice(20, 70);
    const c = json.slice(70);
    expect(await run(multi([{ text: a }, { text: b, citations: cite }, { text: c, citations: cite }]))).toMatchObject({ status: "ok", estimate: { lowUsd: 45, typicalUsd: 130, highUsd: 260 } });
  });

  it("joins a fenced JSON reply split across blocks", async () => {
    const half = Math.floor(json.length / 2);
    const r = await run(multi([{ text: "```json\n" + json.slice(0, half) }, { text: json.slice(half), citations: cite }, { text: "\n```" }]));
    expect(r).toMatchObject({ status: "ok" });
  });

  it("carries the joined answer as raw only when captureRaw is set", async () => {
    const response = multi([{ text: '{"low": 1' }, { text: ", oops" }]);
    expect(await run(response)).toEqual({ status: "missing", reason: "Claude output failed validation" });
    const withRaw = await createLodgingProvider({ client: fake(response).client, now, captureRaw: true }).estimate(req);
    expect(withRaw).toEqual({ status: "missing", reason: "Claude output failed validation", raw: '{"low": 1, oops' });
  });
});
