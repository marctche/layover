import { ALEX_BOARD, CASEY_BOARD, CITIES, MEMBERS, PRESENTER, PROPOSED_ANSWERS, RANKABLE, type Board, type DemoCity, type MemberId } from "./fixture";

// The demo has no database. Everything the presenter changes lives in one cookie that the browser
// writes and the server reads, so the pages stay server-rendered and the engine runs on the real state.

export const DEMO_COOKIE = "layover_demo";

export interface DemoState {
  /** Who the page is shown as. */
  who: MemberId;
  /** Saved rankings by member, as city ids. Alex starts with a full one. */
  boards: Partial<Record<MemberId, Board>>;
  /** The coordinator moved the group on before everyone ranked. */
  advanced: boolean;
  /** Planned activities: "<cityId>|<iso date>" to activity ids. */
  plans: Record<string, string[]>;
  /** Dismissed suggestions: "<cityId>|<iso date>|<suggestion id>". */
  dismissed: string[];
  /** The coordinator's answer on a proposed city. Absent means it is still waiting. */
  proposals: Record<string, "accepted" | "declined">;
}

export function defaultState(): DemoState {
  return { who: PRESENTER, boards: { alex: structuredClone(ALEX_BOARD), casey: structuredClone(CASEY_BOARD) }, advanced: false, plans: {}, dismissed: [], proposals: {} };
}

const MEMBER_IDS = new Set<string>(MEMBERS.map((m) => m.id));
const CITY_IDS = new Set<string>(CITIES.map((c) => c.id));

const idList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && CITY_IDS.has(x)) : []);

function parseBoard(v: unknown): Board | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  return { loveIt: idList(b.loveIt), sure: idList(b.sure), pass: idList(b.pass) };
}

/** Reads the cookie value. Anything malformed falls back to the default state, never an error. */
export function parseState(raw: string | undefined | null): DemoState {
  const base = defaultState();
  if (!raw) return base;
  try {
    const j = JSON.parse(decodeURIComponent(raw)) as Record<string, unknown>;
    const who = typeof j.who === "string" && MEMBER_IDS.has(j.who) ? (j.who as MemberId) : base.who;
    const boards: DemoState["boards"] = {};
    if (j.boards && typeof j.boards === "object") {
      for (const [k, v] of Object.entries(j.boards as Record<string, unknown>)) {
        const b = MEMBER_IDS.has(k) ? parseBoard(v) : null;
        if (b) boards[k as MemberId] = b;
      }
    } else {
      Object.assign(boards, base.boards);
    }
    const plans: DemoState["plans"] = {};
    if (j.plans && typeof j.plans === "object") {
      for (const [k, v] of Object.entries(j.plans as Record<string, unknown>)) {
        if (Array.isArray(v)) plans[k] = v.filter((x): x is string => typeof x === "string").slice(0, 24);
      }
    }
    const dismissed = Array.isArray(j.dismissed) ? j.dismissed.filter((x): x is string => typeof x === "string").slice(0, 200) : [];
    const proposals: DemoState["proposals"] = {};
    if (j.proposals && typeof j.proposals === "object") {
      for (const [k, v] of Object.entries(j.proposals as Record<string, unknown>)) {
        if (CITY_IDS.has(k) && (v === "accepted" || v === "declined")) proposals[k] = v;
      }
    }
    return { who, boards, advanced: j.advanced === true, plans, dismissed, proposals };
  } catch {
    return base;
  }
}

export const serializeState = (s: DemoState): string => encodeURIComponent(JSON.stringify(s));

export type CityStatus = "in" | "suggested" | "declined";

/** Cities from the fixture are in the plan. A proposed city waits until the coordinator answers. */
export function cityStatus(state: DemoState, c: DemoCity): CityStatus {
  if (!c.proposedBy) return "in";
  const a = state.proposals[c.id];
  return a === "accepted" ? "in" : a === "declined" ? "declined" : "suggested";
}

/** Cities the engine, rankings and routes use: everything in the plan, no proposals. */
export const activeCities = (state: DemoState): DemoCity[] => CITIES.filter((c) => cityStatus(state, c) === "in");

/** Cities drawn on the map and listed: the plan plus proposals still waiting. */
export const shownCities = (state: DemoState): DemoCity[] => CITIES.filter((c) => cityStatus(state, c) !== "declined");

export const rankableIds = (state: DemoState): string[] => {
  const on = new Set(activeCities(state).map((c) => c.id));
  return RANKABLE.filter((id) => on.has(id));
};

/**
 * A member's board as the group sees it. Answers Alex and Casey already hold for an accepted proposal
 * join their board; Sam has none, so the city shows up as one more to rank.
 */
export function boardOf(state: DemoState, who: MemberId): Board | undefined {
  const stored = state.boards[who];
  const extra = activeCities(state).filter((c) => c.proposedBy && PROPOSED_ANSWERS[c.id]?.[who]);
  if (!stored || extra.length === 0) return stored;
  const b: Board = { loveIt: [...stored.loveIt], sure: [...stored.sure], pass: [...stored.pass] };
  for (const c of extra) {
    if ([...b.loveIt, ...b.sure, ...b.pass].includes(c.id)) continue;
    const z = PROPOSED_ANSWERS[c.id]![who];
    (z === "love" ? b.loveIt : z === "sure" ? b.sure : b.pass).push(c.id);
  }
  return b;
}

/** Rankable cities this member has not placed in any zone. */
export function unplaced(state: DemoState, who: MemberId): string[] {
  const b = boardOf(state, who);
  const placed = new Set(b ? [...b.loveIt, ...b.sure, ...b.pass] : []);
  return rankableIds(state).filter((id) => !placed.has(id));
}

/** Members (not the coordinator) who have not placed every rankable city. */
export function waitingOn(state: DemoState): MemberId[] {
  return MEMBERS.filter((m) => !m.coordinator && unplaced(state, m.id).length > 0).map((m) => m.id);
}

export const allRanked = (state: DemoState): boolean => waitingOn(state).length === 0;

/** Routes open once everyone has ranked, or the coordinator moves on without them. */
export function stageOf(state: DemoState): "rank_cities" | "compare_routes" {
  return allRanked(state) || state.advanced ? "compare_routes" : "rank_cities";
}

/** Cities by the group's own answers: Love it counts 2, Sure 1, Pass 0, summed over the members who ranked. Ties keep the fixture order. */
export function groupOrder(state: DemoState): string[] {
  const score = new Map<string, number>();
  for (const m of MEMBERS) {
    const b = boardOf(state, m.id);
    if (!b) continue;
    b.loveIt.forEach((id) => score.set(id, (score.get(id) ?? 0) + 2));
    b.sure.forEach((id) => score.set(id, (score.get(id) ?? 0) + 1));
  }
  const rank = (id: string) => (score.get(id) ?? 0) + (CITIES.find((c) => c.id === id)?.pinned ? 100 : 0);
  const ids = activeCities(state).map((c) => c.id);
  return ids.map((id, i) => ({ id, i })).sort((x, y) => rank(y.id) - rank(x.id) || x.i - y.i).map((x) => x.id);
}
