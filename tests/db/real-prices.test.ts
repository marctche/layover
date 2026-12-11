import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asAdmin, asAnon, asUser, attempt, connect, scene, type Scene } from "./helpers";

// Phase 3b: city costs, manual quote widening, pricing runs, caches, price alerts.
// Each test runs in a transaction that is rolled back.
let c: Client;
let s: Scene;
let tokyo: string;
let seoul: string;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  s = await scene(c);
  await asUser(c, s.coordinator);
  const ins = (name: string) =>
    c.query("insert into public.destinations (trip_id, name, suggested_by) values ($1, $2, $3) returning id", [s.tripId, name, s.coordinator]);
  tokyo = (await ins("Tokyo")).rows[0].id as string;
  seoul = (await ins("Seoul")).rows[0].id as string;
  await asAdmin(c);
});
afterEach(async () => {
  await c.query("rollback");
});

const count = async (table: string, where = "true") =>
  ((await c.query(`select count(*)::int as n from public.${table} where ${where}`)).rows[0] as { n: number }).n;

const INSERT_COST = `insert into public.city_costs
  (trip_id, destination_id, category, low_minor, mid_minor, high_minor, currency, source, scope, created_by)
  values ($1, $2, 'lodging', $3, $3, $3, 'USD', $4, $5, $6) returning id`;
const cost = (user: string | null, source = "manual", scope = "shared", dest = () => tokyo) =>
  [s.tripId, dest(), 12000, source, scope, user];

const INSERT_QUOTE = `insert into public.quotes
  (trip_id, kind, mode, from_destination_id, to_destination_id, duration_minutes, amount_minor, currency, source, scope, created_by)
  values ($1, 'leg', 'flight', $2, $3, 150, 20000, 'USD', $4, $5, $6) returning id`;

describe("city_costs", () => {
  it("lets any member insert a manual row as themselves, and nobody else", async () => {
    for (const user of [s.coordinator, s.bob, s.carol]) {
      await asUser(c, user);
      expect((await attempt(c, INSERT_COST, cost(user))).error, `as ${user}`).toBeUndefined();
    }
    await asUser(c, s.bob);
    expect((await attempt(c, INSERT_COST, cost(s.carol))).error).toBeDefined();
    expect((await attempt(c, INSERT_COST, cost(null))).error).toBeDefined();
    await asUser(c, s.outsider);
    expect((await attempt(c, INSERT_COST, cost(s.outsider))).error).toBeDefined();
  });

  it("refuses live, estimate and synthetic rows from browser sessions", async () => {
    for (const user of [s.coordinator, s.bob, s.outsider]) {
      await asUser(c, user);
      for (const source of ["live", "estimate", "synthetic"]) {
        expect((await attempt(c, INSERT_COST, cost(user, source))).error, `${source} as ${user}`).toBeDefined();
      }
    }
    await asAnon(c);
    expect((await attempt(c, INSERT_COST, cost(null, "live"))).error?.code).toBe("42501");
    await asAdmin(c);
    expect(await count("city_costs")).toBe(0);
  });

  it("lets the service role write live rows, readable by members, but never a live row scoped mine", async () => {
    await asAdmin(c);
    await c.query("set local role service_role");
    expect((await attempt(c, INSERT_COST, cost(null, "live"))).error).toBeUndefined();
    expect((await attempt(c, INSERT_COST, cost(null, "live", "mine"))).error?.code).toBe("23514");
    await asUser(c, s.carol);
    expect(await count("city_costs")).toBe(1);
  });

  it("keeps a mine row unreadable to everyone but its author, the coordinator included", async () => {
    await asUser(c, s.bob);
    await c.query(INSERT_COST, cost(s.bob, "manual", "mine"));
    await c.query(INSERT_COST, cost(s.bob, "manual", "shared", () => seoul));
    expect(await count("city_costs")).toBe(2);
    for (const user of [s.coordinator, s.carol, s.outsider]) {
      await asUser(c, user);
      expect(await count("city_costs"), `as ${user}`).toBe(user === s.outsider ? 0 : 1);
    }
  });

  it("lets the author delete their own, the coordinator delete shared rows only, and others nothing", async () => {
    await asUser(c, s.bob);
    const shared = (await c.query(INSERT_COST, cost(s.bob, "manual", "shared"))).rows[0].id as string;
    const mine = (await c.query(INSERT_COST, cost(s.bob, "manual", "mine", () => seoul))).rows[0].id as string;
    const del = (user: string, id: string) =>
      asUser(c, user).then(() => c.query("delete from public.city_costs where id = $1", [id])).then((r) => r.rowCount);
    expect(await del(s.carol, shared)).toBe(0);
    expect(await del(s.carol, mine)).toBe(0);
    expect(await del(s.coordinator, mine)).toBe(0);
    expect(await del(s.coordinator, shared)).toBe(1);
    expect(await del(s.bob, mine)).toBe(1);
    await asAdmin(c);
    expect(await count("city_costs")).toBe(0);
  });

  it("lets nobody delete a machine-priced shared row through a browser session, the coordinator included", async () => {
    await asAdmin(c);
    await c.query("set local role service_role");
    const live = (await c.query(INSERT_COST, cost(null, "live"))).rows[0].id as string;
    await asUser(c, s.coordinator);
    expect((await c.query("delete from public.city_costs where id = $1", [live])).rowCount).toBe(0);
  });

  it("refuses updates by signed-in users", async () => {
    await asUser(c, s.bob);
    await c.query(INSERT_COST, cost(s.bob));
    expect((await attempt(c, "update public.city_costs set mid_minor = 1")).error?.code).toBe("42501");
  });

  it("checks the shape: ordered tiers, one number for manual, fx pairs, stay dates", async () => {
    await asAdmin(c);
    await c.query("set local role service_role");
    const base = (low: number, mid: number, high: number, tail = "") =>
      attempt(
        c,
        `insert into public.city_costs (trip_id, destination_id, category, low_minor, mid_minor, high_minor, currency, source${tail ? ", " + tail.split("|")[0] : ""})
         values ($1, $2, 'lodging', $3, $4, $5, 'USD', 'live'${tail ? ", " + tail.split("|")[1] : ""})`,
        [s.tripId, tokyo, low, mid, high],
      );
    expect((await base(100, 200, 300)).error).toBeUndefined();
    expect((await base(300, 200, 100)).error?.code).toBe("23514");
    expect((await base(1, 2, 3, "fx_rate|1.3")).error?.code).toBe("23514");
    expect((await base(1, 2, 3, "fx_rate, fx_date|1.3, '2026-12-10'")).error).toBeUndefined();
    expect((await base(1, 2, 3, "priced_check_in|'2027-03-02'")).error?.code).toBe("23514");
    expect((await base(1, 2, 3, "priced_check_in, priced_check_out|'2027-03-05', '2027-03-02'")).error?.code).toBe("23514");
    await asUser(c, s.bob);
    expect(
      (await attempt(c, `insert into public.city_costs (trip_id, destination_id, category, low_minor, mid_minor, high_minor, currency, source, created_by)
        values ($1, $2, 'daily_spend', 1, 2, 3, 'USD', 'manual', $3)`, [s.tripId, tokyo, s.bob])).error?.code,
    ).toBe("23514");
  });
});

describe("manual quotes by members", () => {
  it("lets a member add a manual quote as themselves, and never a live one", async () => {
    await asUser(c, s.bob);
    expect((await attempt(c, INSERT_QUOTE, [s.tripId, tokyo, seoul, "manual", "mine", s.bob])).error).toBeUndefined();
    expect((await attempt(c, INSERT_QUOTE, [s.tripId, tokyo, seoul, "manual", "shared", s.carol])).error).toBeDefined();
    for (const source of ["live", "estimate", "synthetic"]) {
      expect((await attempt(c, INSERT_QUOTE, [s.tripId, tokyo, seoul, source, "shared", s.bob])).error, source).toBeDefined();
    }
    await asUser(c, s.outsider);
    expect((await attempt(c, INSERT_QUOTE, [s.tripId, tokyo, seoul, "manual", "shared", s.outsider])).error).toBeDefined();
  });

  it("hides a mine quote from other members and lets only the author delete it", async () => {
    await asUser(c, s.bob);
    const id = (await c.query(INSERT_QUOTE, [s.tripId, tokyo, seoul, "manual", "mine", s.bob])).rows[0].id as string;
    await asUser(c, s.coordinator);
    expect(await count("quotes")).toBe(0);
    expect((await c.query("delete from public.quotes where id = $1", [id])).rowCount).toBe(0);
    await asUser(c, s.bob);
    expect(await count("quotes")).toBe(1);
    expect((await c.query("delete from public.quotes where id = $1", [id])).rowCount).toBe(1);
  });

  it("lets the author or the coordinator delete a shared quote, not another member", async () => {
    await asUser(c, s.bob);
    const a = (await c.query(INSERT_QUOTE, [s.tripId, tokyo, seoul, "manual", "shared", s.bob])).rows[0].id as string;
    await asUser(c, s.carol);
    expect(await count("quotes")).toBe(1);
    expect((await c.query("delete from public.quotes where id = $1", [a])).rowCount).toBe(0);
    await asUser(c, s.coordinator);
    expect((await c.query("delete from public.quotes where id = $1", [a])).rowCount).toBe(1);
  });

  it("lets nobody delete a live quote through a browser session, the coordinator included", async () => {
    await asAdmin(c);
    await c.query("set local role service_role");
    const live = (await c.query(INSERT_QUOTE, [s.tripId, tokyo, seoul, "live", "shared", null])).rows[0].id as string;
    await asUser(c, s.coordinator);
    expect((await c.query("delete from public.quotes where id = $1", [live])).rowCount).toBe(0);
  });

  it("refuses a machine-written quote scoped mine", async () => {
    await asAdmin(c);
    await c.query("set local role service_role");
    expect((await attempt(c, INSERT_QUOTE, [s.tripId, tokyo, seoul, "live", "mine", null])).error?.code).toBe("23514");
  });
});

describe("pricing_runs", () => {
  const insertRun = `insert into public.pricing_runs (trip_id, reason) values ($1, 'trip_created') returning id`;

  it("is readable by members only and writable by no browser session", async () => {
    await asAdmin(c);
    await c.query(insertRun, [s.tripId]);
    await asUser(c, s.bob);
    expect(await count("pricing_runs")).toBe(1);
    expect((await attempt(c, insertRun, [s.tripId])).error?.code).toBe("42501");
    expect((await attempt(c, "update public.pricing_runs set status = 'succeeded'")).error?.code).toBe("42501");
    expect((await attempt(c, "delete from public.pricing_runs")).error?.code).toBe("42501");
    await asUser(c, s.outsider);
    expect(await count("pricing_runs")).toBe(0);
  });

  it("rejects an unknown status or reason", async () => {
    await asAdmin(c);
    expect((await attempt(c, "insert into public.pricing_runs (trip_id, reason, status) values ($1, 'scheduled', 'weird')", [s.tripId])).error?.code).toBe("23514");
    expect((await attempt(c, "insert into public.pricing_runs (trip_id, reason) values ($1, 'because')", [s.tripId])).error?.code).toBe("23514");
  });
});

describe("one active pricing run per trip", () => {
  const insert = (status: string) => attempt(c, "insert into public.pricing_runs (trip_id, reason, status) values ($1, 'manual_refresh', $2)", [s.tripId, status]);

  it("refuses a second queued or running run for the same trip, however it was started", async () => {
    await asAdmin(c);
    expect((await insert("queued")).error).toBeUndefined();
    await c.query("savepoint a");
    expect((await insert("running")).error?.code).toBe("23505");
    await c.query("rollback to savepoint a");
    expect((await insert("queued")).error?.code).toBe("23505");
  });

  it("allows a new run once the first has finished, and one active run on another trip", async () => {
    await asAdmin(c);
    const first = (await c.query("insert into public.pricing_runs (trip_id, reason, status) values ($1, 'scheduled', 'running') returning id", [s.tripId])).rows[0].id as string;
    await c.query("update public.pricing_runs set status = 'failed' where id = $1", [first]);
    expect((await insert("running")).error).toBeUndefined();
    const other = (await c.query("insert into public.trips (name, base_currency, created_by) values ('Other', 'USD', $1) returning id", [s.outsider])).rows[0].id as string;
    expect((await attempt(c, "insert into public.pricing_runs (trip_id, reason, status) values ($1, 'scheduled', 'running')", [other])).error).toBeUndefined();
  });
});

describe("deleting a profile", () => {
  it("removes the member's own manual and mine prices, keeps shared manual quotes and machine rows", async () => {
    await asUser(c, s.bob);
    await c.query(INSERT_QUOTE, [s.tripId, tokyo, seoul, "manual", "mine", s.bob]);
    const sharedQuote = (await c.query(INSERT_QUOTE, [s.tripId, tokyo, seoul, "manual", "shared", s.bob])).rows[0].id as string;
    await c.query(INSERT_COST, cost(s.bob));
    await c.query(INSERT_COST, cost(s.bob, "manual", "mine"));
    await asAdmin(c);
    await c.query("set local role service_role");
    await c.query(INSERT_QUOTE, [s.tripId, tokyo, seoul, "live", "shared", null]);
    await asAdmin(c);
    const del = await attempt(c, "delete from public.profiles where id = $1", [s.bob]);
    expect(del.error).toBeUndefined();
    expect(await count("city_costs", `trip_id = '${s.tripId}'`)).toBe(0);
    expect(await count("quotes", `trip_id = '${s.tripId}' and scope = 'mine'`)).toBe(0);
    expect(await count("quotes", `trip_id = '${s.tripId}'`)).toBe(2);
    expect((await c.query("select created_by from public.quotes where id = $1", [sharedQuote])).rows[0].created_by).toBeNull();
  });
});

describe("caches", () => {
  const key = "a".repeat(64);

  it("cannot be read or written by browser sessions", async () => {
    await asAdmin(c);
    await c.query("set local role service_role");
    await c.query("insert into public.daily_spend_cache (city_key, year, currency, low_minor, mid_minor, high_minor, source) values ('jp-tokyo', 2027, 'USD', 5000, 8000, 12000, 'live')");
    await c.query("insert into public.provider_cache (cache_key, response, expires_at) values ($1, '{}', now() + interval '1 day')", [key]);
    for (const user of [s.coordinator, s.bob]) {
      await asUser(c, user);
      for (const t of ["daily_spend_cache", "provider_cache"]) {
        expect((await attempt(c, `select * from public.${t}`)).error?.code, `read ${t}`).toBe("42501");
        expect((await attempt(c, `delete from public.${t}`)).error?.code, `delete ${t}`).toBe("42501");
      }
      expect((await attempt(c, "insert into public.daily_spend_cache (city_key, year, currency, low_minor, mid_minor, high_minor, source) values ('x', 2027, 'USD', 1, 2, 3, 'live')")).error?.code).toBe("42501");
      expect((await attempt(c, "insert into public.provider_cache (cache_key, response, expires_at) values ($1, '{}', now() + interval '1 day')", ["b".repeat(64)])).error?.code).toBe("42501");
      expect((await attempt(c, "update public.daily_spend_cache set mid_minor = 1")).error?.code).toBe("42501");
    }
    await asAnon(c);
    expect((await attempt(c, "select * from public.provider_cache")).error?.code).toBe("42501");
  });

  it("keeps provider failures server only and refuses a stored API key", async () => {
    await asAdmin(c);
    await c.query("set local role service_role");
    await c.query("insert into public.provider_failures (cache_key, params, response, expires_at) values ($1, '{\"engine\":\"google_flights\"}', '{\"error\":\"x\"}', now() + interval '1 day')", ["c".repeat(64)]);
    expect((await attempt(c, "insert into public.provider_failures (cache_key, params, response, expires_at) values ($1, '{\"api_key\":\"k\"}', '{}', now() + interval '1 day')", ["c".repeat(64)])).error?.code).toBe("23514");
    await asUser(c, s.bob);
    expect((await attempt(c, "select * from public.provider_failures")).error?.code).toBe("42501");
    await asAnon(c);
    expect((await attempt(c, "select * from public.provider_failures")).error?.code).toBe("42501");
  });

  it("keeps one daily-spend row per city and year, and a well-formed cache key", async () => {
    await asAdmin(c);
    await c.query("set local role service_role");
    const ins = "insert into public.daily_spend_cache (city_key, year, currency, low_minor, mid_minor, high_minor, source) values ('jp-tokyo', 2027, 'USD', 1, 2, 3, 'live')";
    await c.query(ins);
    expect((await attempt(c, ins)).error?.code).toBe("23505");
    expect((await attempt(c, "insert into public.provider_cache (cache_key, response, expires_at) values ('nope', '{}', now() + interval '1 day')")).error?.code).toBe("23514");
  });
});

describe("price_notifications", () => {
  async function seedAlerts() {
    await asAdmin(c);
    const run = (await c.query("insert into public.pricing_runs (trip_id, reason) values ($1, 'scheduled') returning id", [s.tripId])).rows[0].id as string;
    for (const user of [s.bob, s.carol]) {
      await c.query(
        `insert into public.price_notifications (trip_id, user_id, pricing_run_id, direction, subject, label, old_minor, new_minor, currency, priced_at)
         values ($1, $2, $3, 'rise', 'route', 'Most Wanted', 100000, 125000, 'USD', now())`,
        [s.tripId, user, run],
      );
    }
    return run;
  }

  it("shows each member only their own alerts", async () => {
    await seedAlerts();
    for (const user of [s.bob, s.carol]) {
      await asUser(c, user);
      expect(await count("price_notifications"), user).toBe(1);
    }
    await asUser(c, s.coordinator);
    expect(await count("price_notifications")).toBe(0);
    await asUser(c, s.outsider);
    expect(await count("price_notifications")).toBe(0);
  });

  it("lets a member mark their own read but change nothing else, and not insert or delete", async () => {
    const run = await seedAlerts();
    await asUser(c, s.bob);
    expect((await c.query("update public.price_notifications set read_at = now()")).rowCount).toBe(1);
    expect((await attempt(c, "update public.price_notifications set new_minor = 1")).error?.code).toBe("42501");
    expect((await attempt(c, "delete from public.price_notifications")).error?.code).toBe("42501");
    expect(
      (await attempt(c, `insert into public.price_notifications (trip_id, user_id, pricing_run_id, direction, subject, label, old_minor, new_minor, currency, priced_at)
        values ($1, $2, $3, 'rise', 'route', 'x', 1, 2, 'USD', now())`, [s.tripId, s.bob, run])).error?.code,
    ).toBe("42501");
    await asAdmin(c);
    expect(await count("price_notifications", "read_at is not null")).toBe(1);
  });

  it("is removed with the member", async () => {
    await seedAlerts();
    await asAdmin(c);
    await c.query("delete from public.trip_members where trip_id = $1 and user_id = $2", [s.tripId, s.bob]);
    expect(await count("price_notifications")).toBe(1);
  });
});

describe("trip activity", () => {
  it("lets a member touch the activity time, and an outsider not", async () => {
    await asAdmin(c);
    await c.query("update public.trips set last_activity_at = now() - interval '10 days' where id = $1", [s.tripId]);
    await asUser(c, s.bob);
    await c.query("select public.touch_trip_activity($1)", [s.tripId]);
    await asAdmin(c);
    expect(await count("trips", "last_activity_at > now() - interval '1 minute'")).toBe(1);
    await asUser(c, s.outsider);
    expect((await attempt(c, "select public.touch_trip_activity($1)", [s.tripId])).error).toBeDefined();
  });

  it("gives members no direct update on it", async () => {
    await asUser(c, s.coordinator);
    expect((await attempt(c, "update public.trips set last_activity_at = now()")).error?.code).toBe("42501");
  });

  it("has row-level security on every new table and no grant to anon", async () => {
    const tables = ["city_costs", "pricing_runs", "daily_spend_cache", "provider_cache", "price_notifications"];
    await asAdmin(c);
    const rls = await c.query(
      "select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and relname = any($1) and not relrowsecurity",
      [tables],
    );
    expect(rls.rows).toEqual([]);
    const grants = await c.query(
      "select table_name from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon' and table_name = any($1)",
      [tables],
    );
    expect(grants.rows).toEqual([]);
  });
});
