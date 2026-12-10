import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asAdmin, asAnon, asUser, attempt, connect, scene, type Scene } from "./helpers";

// Workspace v1: countries, suggestion lifecycle, the accepted-city cap, answers and the
// ranking RPC. Each test runs in a transaction that is rolled back.
let c: Client;
let s: Scene;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  s = await scene(c);
});
afterEach(async () => {
  await c.query("rollback");
});

async function addCity(who: string, name: string, status?: string): Promise<string> {
  await asUser(c, who);
  const r = status
    ? await c.query("insert into public.destinations (trip_id, name, suggested_by, status) values ($1, $2, $3, $4) returning id", [s.tripId, name, who, status])
    : await c.query("insert into public.destinations (trip_id, name, suggested_by) values ($1, $2, $3) returning id", [s.tripId, name, who]);
  return r.rows[0].id as string;
}

const statusOf = async (id: string) => {
  await asAdmin(c);
  return ((await c.query("select status from public.destinations where id = $1", [id])).rows[0] as { status: string }).status;
};

describe("trip_countries", () => {
  it("lets members suggest, only the coordinator accept or remove, and hides rows from outsiders", async () => {
    await asUser(c, s.bob);
    await c.query("insert into public.trip_countries (trip_id, country_code, status, suggested_by) values ($1, 'JP', 'suggested', $2)", [s.tripId, s.bob]);
    // A member cannot insert an accepted country, nor as someone else.
    expect((await attempt(c, "insert into public.trip_countries (trip_id, country_code, status, suggested_by) values ($1, 'KR', 'accepted', $2)", [s.tripId, s.bob])).error?.code).toBe("42501");
    expect((await attempt(c, "insert into public.trip_countries (trip_id, country_code, status, suggested_by) values ($1, 'KR', 'suggested', $2)", [s.tripId, s.carol])).error?.code).toBe("42501");
    // Members cannot promote or delete.
    expect((await c.query("update public.trip_countries set status = 'accepted' where trip_id = $1", [s.tripId])).rowCount).toBe(0);
    expect((await c.query("delete from public.trip_countries where trip_id = $1", [s.tripId])).rowCount).toBe(0);

    await asUser(c, s.coordinator);
    expect((await c.query("update public.trip_countries set status = 'accepted' where trip_id = $1", [s.tripId])).rowCount).toBe(1);
    await c.query("insert into public.trip_countries (trip_id, country_code, status, suggested_by) values ($1, 'KR', 'accepted', $2)", [s.tripId, s.coordinator]);
    expect((await c.query("select * from public.trip_countries")).rowCount).toBe(2);

    await asUser(c, s.carol);
    expect((await c.query("select * from public.trip_countries")).rowCount).toBe(2);
    await asUser(c, s.outsider);
    expect((await c.query("select * from public.trip_countries")).rowCount).toBe(0);
    expect((await attempt(c, "insert into public.trip_countries (trip_id, country_code, status, suggested_by) values ($1, 'CN', 'suggested', $2)", [s.tripId, s.outsider])).error?.code).toBe("42501");
    await asAnon(c);
    expect((await attempt(c, "select * from public.trip_countries")).error?.code).toBe("42501");
  });

  it("rejects malformed codes and duplicates", async () => {
    await asUser(c, s.coordinator);
    expect((await attempt(c, "insert into public.trip_countries (trip_id, country_code, status, suggested_by) values ($1, 'jp', 'accepted', $2)", [s.tripId, s.coordinator])).error?.code).toBe("23514");
    await c.query("insert into public.trip_countries (trip_id, country_code, status, suggested_by) values ($1, 'JP', 'accepted', $2)", [s.tripId, s.coordinator]);
    expect((await attempt(c, "insert into public.trip_countries (trip_id, country_code, status, suggested_by) values ($1, 'JP', 'accepted', $2)", [s.tripId, s.coordinator])).error?.code).toBe("23505");
  });
});

describe("destination status", () => {
  it("defaults to suggested for a member and accepted for the coordinator", async () => {
    const memberCity = await addCity(s.bob, "Seoul");
    const coordCity = await addCity(s.coordinator, "Tokyo");
    expect(await statusOf(memberCity)).toBe("suggested");
    expect(await statusOf(coordCity)).toBe("accepted");
  });

  it("refuses a member inserting an accepted city and a member accepting one", async () => {
    await asUser(c, s.bob);
    expect((await attempt(c, "insert into public.destinations (trip_id, name, suggested_by, status) values ($1, 'Busan', $2, 'accepted')", [s.tripId, s.bob])).error?.code).toBe("42501");
    const id = await addCity(s.bob, "Seoul");
    await asUser(c, s.carol);
    expect((await c.query("update public.destinations set status = 'accepted' where id = $1", [id])).rowCount).toBe(0);
    await asUser(c, s.coordinator);
    expect((await c.query("update public.destinations set status = 'accepted' where id = $1", [id])).rowCount).toBe(1);
    expect(await statusOf(id)).toBe("accepted");
  });

  it("caps accepted cities at 8 but not suggestions", async () => {
    for (let i = 0; i < 8; i++) await addCity(s.coordinator, `City ${i}`);
    expect((await attempt(c, "insert into public.destinations (trip_id, name, suggested_by) values ($1, 'City 9', $2)", [s.tripId, s.coordinator])).error?.code).toBe("23514");
    // Suggestions are not counted, and cannot be promoted past the cap.
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push(await addCity(s.bob, `Idea ${i}`));
    await asUser(c, s.coordinator);
    expect((await attempt(c, "update public.destinations set status = 'accepted' where id = $1", [ids[0]])).error?.code).toBe("23514");
    // Removing one accepted city makes room.
    await c.query("delete from public.destinations where trip_id = $1 and name = 'City 0'", [s.tripId]);
    expect((await c.query("update public.destinations set status = 'accepted' where id = $1", [ids[0]])).rowCount).toBe(1);
  });

  it("keeps status the only updatable column", async () => {
    const id = await addCity(s.coordinator, "Tokyo");
    expect((await attempt(c, "update public.destinations set name = 'Hacked' where id = $1", [id])).error?.code).toBe("42501");
  });
});

describe("fixed-event requests", () => {
  it("lets a member propose a suggested event only, and only the coordinator accept it", async () => {
    const tokyo = await addCity(s.coordinator, "Tokyo");
    await asUser(c, s.bob);
    const insert = "insert into public.trip_fixed_events (trip_id, destination_id, label, start_date, end_date, status, suggested_by) values ($1, $2, 'Concert', '2027-03-02', '2027-03-02', $3, $4) returning id";
    expect((await attempt(c, insert, [s.tripId, tokyo, "accepted", s.bob])).error?.code).toBe("42501");
    expect((await attempt(c, insert, [s.tripId, tokyo, "suggested", s.carol])).error?.code).toBe("42501");
    const id = ((await c.query(insert, [s.tripId, tokyo, "suggested", s.bob])).rows[0] as { id: string }).id;
    expect((await c.query("update public.trip_fixed_events set status = 'accepted' where id = $1", [id])).rowCount).toBe(0);
    await asUser(c, s.coordinator);
    expect((await c.query("update public.trip_fixed_events set status = 'accepted' where id = $1", [id])).rowCount).toBe(1);
    await asUser(c, s.outsider);
    expect((await c.query("select * from public.trip_fixed_events")).rowCount).toBe(0);
  });

  it("defaults the coordinator's events to accepted", async () => {
    const tokyo = await addCity(s.coordinator, "Tokyo");
    const r = await c.query("insert into public.trip_fixed_events (trip_id, destination_id, label, start_date, end_date) values ($1, $2, 'Match', '2027-03-02', '2027-03-04') returning status", [s.tripId, tokyo]);
    expect((r.rows[0] as { status: string }).status).toBe("accepted");
  });
});

describe("answers and save_my_city_ranking", () => {
  let a: string;
  let b: string;
  let d: string;
  beforeEach(async () => {
    a = await addCity(s.coordinator, "Tokyo");
    b = await addCity(s.coordinator, "Osaka");
    d = await addCity(s.coordinator, "Kyoto");
  });

  const rank = (zones: object) => c.query("select public.save_my_city_ranking($1, $2::jsonb)", [s.tripId, JSON.stringify(zones)]);
  const mine = async (who: string) => {
    await asUser(c, who);
    return (await c.query("select destination_id, zone, rank_order from public.destination_preferences where user_id = $1 order by zone, rank_order", [who])).rows as {
      destination_id: string;
      zone: string;
      rank_order: number;
    }[];
  };

  it("stores open answers visible to the group and writable only by the owner", async () => {
    await asUser(c, s.bob);
    await c.query("insert into public.destination_preferences (trip_id, destination_id, user_id, zone) values ($1, $2, $3, 'love_it')", [s.tripId, a, s.bob]);
    await asUser(c, s.carol);
    expect((await c.query("select * from public.destination_preferences")).rowCount).toBe(1);
    expect((await c.query("update public.destination_preferences set zone = 'pass' where user_id = $1", [s.bob])).rowCount).toBe(0);
    expect((await attempt(c, "insert into public.destination_preferences (trip_id, destination_id, user_id, zone) values ($1, $2, $3, 'sure')", [s.tripId, b, s.bob])).error?.code).toBe("42501");
    await asUser(c, s.outsider);
    expect((await c.query("select * from public.destination_preferences")).rowCount).toBe(0);
  });

  it("requires a score or a zone, and a zone for a rank", async () => {
    await asUser(c, s.bob);
    expect((await attempt(c, "insert into public.destination_preferences (trip_id, destination_id, user_id) values ($1, $2, $3)", [s.tripId, a, s.bob])).error?.code).toBe("23514");
    expect((await attempt(c, "insert into public.destination_preferences (trip_id, destination_id, user_id, score, rank_order) values ($1, $2, $3, 1, 0)", [s.tripId, a, s.bob])).error?.code).toBe("23514");
  });

  it("replaces the caller's ordered zones atomically and reorders without index clashes", async () => {
    await asUser(c, s.bob);
    await rank({ love_it: [a, b], sure: [d], pass: [] });
    expect(await mine(s.bob)).toEqual([
      { destination_id: a, zone: "love_it", rank_order: 0 },
      { destination_id: b, zone: "love_it", rank_order: 1 },
      { destination_id: d, zone: "sure", rank_order: 0 },
    ]);
    await asUser(c, s.bob);
    await rank({ love_it: [b, a], sure: [], pass: [d] });
    expect(await mine(s.bob)).toEqual([
      { destination_id: b, zone: "love_it", rank_order: 0 },
      { destination_id: a, zone: "love_it", rank_order: 1 },
      { destination_id: d, zone: "pass", rank_order: 0 },
    ]);
  });

  it("never touches another member's board", async () => {
    await asUser(c, s.bob);
    await rank({ love_it: [a], sure: [], pass: [] });
    await asUser(c, s.carol);
    await rank({ love_it: [], sure: [], pass: [a] });
    expect(await mine(s.bob)).toEqual([{ destination_id: a, zone: "love_it", rank_order: 0 }]);
    expect(await mine(s.carol)).toEqual([{ destination_id: a, zone: "pass", rank_order: 0 }]);
  });

  it("refuses duplicates, suggested or foreign cities, outsiders and anon", async () => {
    const suggested = await addCity(s.bob, "Nagoya");
    await asUser(c, s.bob);
    expect((await attempt(c, "select public.save_my_city_ranking($1, $2::jsonb)", [s.tripId, JSON.stringify({ love_it: [a], sure: [a], pass: [] })])).error?.code).toBe("22023");
    expect((await attempt(c, "select public.save_my_city_ranking($1, $2::jsonb)", [s.tripId, JSON.stringify({ love_it: [suggested], sure: [], pass: [] })])).error?.code).toBe("22023");
    expect((await attempt(c, "select public.save_my_city_ranking($1, $2::jsonb)", [s.tripId, "[]"])).error?.code).toBe("22023");
    await asUser(c, s.outsider);
    expect((await attempt(c, "select public.save_my_city_ranking($1, $2::jsonb)", [s.tripId, JSON.stringify({ love_it: [a] })])).error?.code).toBe("42501");
    await asAnon(c);
    expect((await attempt(c, "select public.save_my_city_ranking($1, $2::jsonb)", [s.tripId, JSON.stringify({ love_it: [a] })])).error?.code).toBe("42501");
  });
});

describe("trip stage", () => {
  const stage = async () => ((await c.query("select stage from public.trips where id = $1", [s.tripId])).rows[0] as { stage: string }).stage;

  it("starts at suggest_and_rate and moves only by the coordinator", async () => {
    await asUser(c, s.coordinator);
    expect(await stage()).toBe("suggest_and_rate");
    await asUser(c, s.bob);
    expect((await c.query("update public.trips set stage = 'rank_cities' where id = $1", [s.tripId])).rowCount).toBe(0);
    await asUser(c, s.coordinator);
    expect((await c.query("update public.trips set stage = 'rank_cities' where id = $1", [s.tripId])).rowCount).toBe(1);
    expect(await stage()).toBe("rank_cities");
    expect((await attempt(c, "update public.trips set stage = 'bogus' where id = $1", [s.tripId])).error?.code).toBe("23514");
  });
});

describe("budgets stay private", () => {
  it("still shows other members only the band function's output", async () => {
    await asUser(c, s.bob);
    await c.query("insert into public.member_budgets (trip_id, user_id, ceiling_minor, currency) values ($1, $2, 987654321, 'USD')", [s.tripId, s.bob]);
    await asUser(c, s.carol);
    expect((await c.query("select * from public.member_budgets")).rowCount).toBe(0);
    const bands = await c.query("select * from public.trip_member_bands($1)", [s.tripId]);
    expect(bands.rows).toEqual([{ user_id: s.bob, band: "4k_plus" }]);
  });
});
