import { createHmac, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPricingStore, type NewPriceNotification, type PricingStore } from "../../src/server/pricing-store";
import { asAdmin, connect, scene, type Scene } from "./helpers";

// Runs the real pricing store (the code the app and the cron route call) against the local
// Supabase stack through PostgREST, with real role claims: a member session, an outsider session
// and the service role. Unlike the other database tests, the data here is committed (PostgREST
// uses its own connection), so everything is removed in afterAll.
//
// The API URL and signing secret default to the local stack's public demo values and are refused
// unless the URL is local, so this can never reach a hosted project.
const API_URL = process.env.LAYOVER_TEST_SUPABASE_URL ?? "http://127.0.0.1:54321";
const JWT_SECRET = process.env.LAYOVER_TEST_JWT_SECRET ?? "super-secret-jwt-token-with-at-least-32-characters-long";

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const head = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ ...claims, iss: "supabase-demo", exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${head}.${createHmac("sha256", JWT_SECRET).update(head).digest("base64url")}`;
}
function clientFor(role: "anon" | "authenticated" | "service_role", sub?: string): SupabaseClient {
  const token = jwt(sub ? { role, sub } : { role });
  return createClient(API_URL, jwt({ role: "anon" }), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

let pg: Client;
let s: Scene;
let service: PricingStore;
let as: Record<"coordinator" | "bob" | "carol" | "outsider", PricingStore>;
let otherTripId: string;
const userIds: string[] = [];

beforeAll(async () => {
  const host = new URL(API_URL).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") throw new Error(`Refusing to run against ${host}: local stack only.`);
  pg = await connect();
  await pg.query("begin");
  s = await scene(pg);
  await asAdmin(pg);
  // A second trip the members are not part of, for ordering and selection checks.
  otherTripId = (await pg.query("insert into public.trips (name, base_currency, created_by) values ('Other', 'USD', $1) returning id", [s.outsider])).rows[0].id as string;
  await pg.query("commit");
  userIds.push(s.coordinator, s.bob, s.carol, s.outsider);
  service = createPricingStore(clientFor("service_role"));
  as = {
    coordinator: createPricingStore(clientFor("authenticated", s.coordinator)),
    bob: createPricingStore(clientFor("authenticated", s.bob)),
    carol: createPricingStore(clientFor("authenticated", s.carol)),
    outsider: createPricingStore(clientFor("authenticated", s.outsider)),
  };
});

afterAll(async () => {
  await asAdmin(pg);
  await pg.query("delete from public.trips where id = any($1)", [[s.tripId, otherTripId]]);
  await pg.query("delete from auth.users where id = any($1)", [userIds]);
  await pg.end();
});

const run = async (tripId: string, reason: "trip_created" | "scheduled" | "manual_refresh", patch: { status?: "succeeded" | "partial" | "failed" | "running"; finishedAt?: string } = {}) => {
  // One unfinished run per trip is enforced, so earlier ones are closed first.
  await pg.query("update public.pricing_runs set status = 'failed' where trip_id = $1 and status in ('queued', 'running')", [tripId]);
  const row = await service.createPricingRun({ tripId, reason, requestedBy: null });
  if (patch.status) {
    const startedAt = patch.finishedAt ? new Date(Date.parse(patch.finishedAt) - 1000).toISOString() : undefined;
    await service.updatePricingRun(row.id, { status: patch.status, startedAt, finishedAt: patch.finishedAt });
  }
  return row;
};

describe("latestRunWithReason", () => {
  it("returns the newest run of that reason for that trip only", async () => {
    expect(await service.latestRunWithReason(s.tripId, "manual_refresh")).toBeNull();
    const first = await run(s.tripId, "manual_refresh");
    await run(s.tripId, "scheduled");
    const second = await run(s.tripId, "manual_refresh");
    await run(otherTripId, "manual_refresh");
    const found = await service.latestRunWithReason(s.tripId, "manual_refresh");
    expect(found?.id).toBe(second.id);
    expect(found?.id).not.toBe(first.id);
    expect(found?.tripId).toBe(s.tripId);
    expect((await service.latestRunWithReason(s.tripId, "scheduled"))?.reason).toBe("scheduled");
    expect(await service.latestRunWithReason(s.tripId, "trip_created")).toBeNull();
  });

  it("is readable by a member and shows an outsider nothing", async () => {
    expect((await as.bob.latestRunWithReason(s.tripId, "manual_refresh"))?.tripId).toBe(s.tripId);
    expect(await as.outsider.latestRunWithReason(s.tripId, "manual_refresh")).toBeNull();
  });
});

describe("lastPricedByTrip", () => {
  it("takes the latest finish among succeeded and partial runs, ignoring failed, running and unfinished", async () => {
    expect((await service.lastPricedByTrip([])).size).toBe(0);
    expect((await service.lastPricedByTrip([s.tripId])).size).toBe(0);
    await run(s.tripId, "scheduled", { status: "succeeded", finishedAt: "2026-12-01T10:00:00.000Z" });
    await run(s.tripId, "scheduled", { status: "partial", finishedAt: "2026-12-03T10:00:00.000Z" });
    await run(s.tripId, "scheduled", { status: "failed", finishedAt: "2026-12-09T10:00:00.000Z" });
    await run(s.tripId, "scheduled", { status: "running" });
    await run(otherTripId, "scheduled", { status: "succeeded", finishedAt: "2026-12-05T10:00:00.000Z" });
    const map = await service.lastPricedByTrip([s.tripId, otherTripId, randomUUID()]);
    expect(map.size).toBe(2);
    expect(Date.parse(map.get(s.tripId)!)).toBe(Date.parse("2026-12-03T10:00:00.000Z"));
    expect(Date.parse(map.get(otherTripId)!)).toBe(Date.parse("2026-12-05T10:00:00.000Z"));
  });
});

describe("price notifications through the store", () => {
  const note = (userId: string, runId: string, label: string, tripId = s.tripId): NewPriceNotification => ({
    tripId, userId, pricingRunId: runId, direction: "rise", subject: "route", label, oldMinor: 100000, newMinor: 125000, currency: "USD", pricedAt: "2026-12-10T12:00:00.000Z",
  });

  it("stores alerts per member; each member lists only their own, an outsider none, anon none", async () => {
    const r = await run(s.tripId, "scheduled");
    await service.insertPriceNotifications([note(s.bob, r.id, "Bob route"), note(s.bob, r.id, "Bob route 2"), note(s.carol, r.id, "Carol route")]);
    expect((await as.bob.listMyNotifications()).map((n) => n.label).sort()).toEqual(["Bob route", "Bob route 2"]);
    expect((await as.carol.listMyNotifications()).map((n) => n.label)).toEqual(["Carol route"]);
    expect(await as.coordinator.listMyNotifications()).toEqual([]);
    expect(await as.outsider.listMyNotifications()).toEqual([]);
    const mine = (await as.bob.listMyNotifications())[0]!;
    expect(mine).toMatchObject({ tripId: s.tripId, userId: s.bob, pricingRunId: r.id, direction: "rise", subject: "route", oldMinor: 100000, newMinor: 125000, currency: "USD", readAt: null });
    expect(Date.parse(mine.pricedAt)).toBe(Date.parse("2026-12-10T12:00:00.000Z"));
    expect(await createPricingStore(clientFor("anon")).listMyNotifications().catch(() => "refused")).toSatisfy((v: unknown) => v === "refused" || (Array.isArray(v) && v.length === 0));
    expect((await as.bob.listMyNotifications(1)).length).toBe(1);
  });

  it("marks only the caller's own alerts read; another member's ids do nothing", async () => {
    const bobIds = (await as.bob.listMyNotifications()).map((n) => n.id);
    const carolIds = (await as.carol.listMyNotifications()).map((n) => n.id);
    // Carol and an outsider try to mark Bob's alerts.
    await as.carol.markNotificationsRead(bobIds, new Date());
    await as.outsider.markNotificationsRead([...bobIds, ...carolIds], new Date());
    expect((await as.bob.listMyNotifications()).every((n) => n.readAt === null)).toBe(true);
    expect((await as.carol.listMyNotifications()).every((n) => n.readAt === null)).toBe(true);
    // Bob marks his own plus Carol's in one call: only his change.
    const when = new Date("2026-12-11T09:00:00.000Z");
    await as.bob.markNotificationsRead([...bobIds, ...carolIds], when);
    const bobNow = await as.bob.listMyNotifications();
    expect(bobNow.every((n) => n.readAt !== null && Date.parse(n.readAt) === when.getTime())).toBe(true);
    expect((await as.carol.listMyNotifications()).every((n) => n.readAt === null)).toBe(true);
    await as.bob.markNotificationsRead([], when);
  });

  it("refuses an alert for someone who is not a member of the trip, and a browser session writing one", async () => {
    const r = await run(s.tripId, "scheduled");
    await expect(service.insertPriceNotifications([note(s.outsider, r.id, "Not a member")])).rejects.toBeDefined();
    await expect(as.bob.insertPriceNotifications([note(s.bob, r.id, "Self-made")])).rejects.toBeDefined();
    expect((await as.bob.listMyNotifications()).some((n) => n.label === "Self-made")).toBe(false);
    expect((await as.outsider.listMyNotifications()).length).toBe(0);
  });

  it("keeps a removed member's alerts out of the list", async () => {
    const r = await run(s.tripId, "scheduled");
    await service.insertPriceNotifications([note(s.carol, r.id, "Before removal")]);
    await pg.query("delete from public.trip_members where trip_id = $1 and user_id = $2", [s.tripId, s.carol]);
    expect(await as.carol.listMyNotifications()).toEqual([]);
  });
});

describe("trip activity and the cron trip selection", () => {
  const setActivity = (tripId: string, interval: string) =>
    pg.query(`update public.trips set last_activity_at = now() - interval '${interval}' where id = $1`, [tripId]);
  const sinceSixDays = () => new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);

  it("selects trips with activity inside the window, and the member touch brings an old trip back", async () => {
    await setActivity(s.tripId, "10 days");
    await setActivity(otherTripId, "1 day");
    let active = await service.listTripsActiveSince(sinceSixDays());
    expect(active).toContain(otherTripId);
    expect(active).not.toContain(s.tripId);
    await as.bob.touchTripActivity(s.tripId);
    active = await service.listTripsActiveSince(sinceSixDays());
    expect(active).toContain(s.tripId);
  });

  it("refuses the touch from a non-member and leaves the time alone", async () => {
    await setActivity(s.tripId, "10 days");
    await expect(as.outsider.touchTripActivity(s.tripId)).rejects.toBeDefined();
    expect(await service.listTripsActiveSince(sinceSixDays())).not.toContain(s.tripId);
  });

  it("leaves out trips past approval, however recent", async () => {
    await pg.query("update public.trips set last_activity_at = now(), stage = 'approved' where id = $1", [s.tripId]);
    expect(await service.listTripsActiveSince(sinceSixDays())).not.toContain(s.tripId);
    await pg.query("update public.trips set stage = 'rank_cities' where id = $1", [s.tripId]);
    expect(await service.listTripsActiveSince(sinceSixDays())).toContain(s.tripId);
  });
});
