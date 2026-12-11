import { ALEX_BOARD, CASEY_BOARD, CITIES, MEMBERS, PRESENTER, RANKABLE, type Board, type MemberId } from "./fixture";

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
}

export function defaultState(): DemoState {
  return { who: PRESENTER, boards: { alex: structuredClone(ALEX_BOARD), casey: structuredClone(CASEY_BOARD) }, advanced: false, plans: {}, dismissed: [] };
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
    return { who, boards, advanced: j.advanced === true, plans, dismissed };
  } catch {
    return base;
  }
}

export const serializeState = (s: DemoState): string => encodeURIComponent(JSON.stringify(s));

/** Rankable cities this member has not placed in any zone. */
export function unplaced(state: DemoState, who: MemberId): string[] {
  const b = state.boards[who];
  const placed = new Set(b ? [...b.loveIt, ...b.sure, ...b.pass] : []);
  return RANKABLE.filter((id) => !placed.has(id));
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
    const b = state.boards[m.id];
    if (!b) continue;
    b.loveIt.forEach((id) => score.set(id, (score.get(id) ?? 0) + 2));
    b.sure.forEach((id) => score.set(id, (score.get(id) ?? 0) + 1));
  }
  const rank = (id: string) => (score.get(id) ?? 0) + (CITIES.find((c) => c.id === id)?.pinned ? 100 : 0);
  const ids = CITIES.map((c) => c.id);
  return ids.map((id, i) => ({ id, i })).sort((x, y) => rank(y.id) - rank(x.id) || x.i - y.i).map((x) => x.id);
}
