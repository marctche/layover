import { must } from "./util";

export interface AllocationCity {
  id: string;
  minNights: number;
  maxNights?: number;
  /** Group preference weight; higher gets spare nights first. */
  weight: number;
}

export interface AllocationEvent {
  cityId: string;
  firstNight: number;
  lastNight: number;
}

export type AllocationResult = { ok: true; nights: number[] } | { ok: false };
export type WindowAllocationResult = { ok: true; startNight: number; nights: number[] } | { ok: false };

interface Reach {
  /** forward[p][s]: first p cities can end exactly at night s. */
  forward: boolean[][];
  /** backward[p][s]: cities p.. can fill nights s..total. */
  backward: boolean[][];
}

/**
 * Exact night allocation for a fixed city order.
 *
 * Feasibility is a DP over (position, nights used) in which a stay starting at
 * night s with n nights must cover every event of that city. Spare nights are
 * then handed out greedily: cities in descending group weight (ties by city id, so
 * the result does not depend on route position) each take the largest stay that still leaves the rest feasible, and
 * are then pinned. Because the oracle is exact, a valid allocation is always
 * found when one exists.
 */
export function allocateNights(
  order: readonly AllocationCity[],
  totalNights: number,
  events: readonly AllocationEvent[],
): AllocationResult {
  const k = order.length;
  if (k === 0 || totalNights <= 0) return { ok: false };

  const lo = order.map((c) => c.minNights);
  const hi = order.map((c) => Math.min(c.maxNights ?? totalNights, totalNights));
  const eventsAt = order.map((c) => events.filter((e) => e.cityId === c.id));

  const covers = (pos: number, start: number, n: number) =>
    eventsAt[pos]!.every((e) => start <= e.firstNight && start + n - 1 >= e.lastNight);

  const reach = (): Reach => {
    const forward = Array.from({ length: k + 1 }, () => new Array<boolean>(totalNights + 1).fill(false));
    const backward = Array.from({ length: k + 1 }, () => new Array<boolean>(totalNights + 1).fill(false));
    must(forward[0], "forward row")[0] = true;
    for (let p = 0; p < k; p++) {
      const row = must(forward[p], "forward row");
      const next = must(forward[p + 1], "forward row");
      for (let s = 0; s <= totalNights; s++) {
        if (!row[s]) continue;
        for (let n = must(lo[p], "lo"); n <= Math.min(must(hi[p], "hi"), totalNights - s); n++) {
          if (covers(p, s, n)) next[s + n] = true;
        }
      }
    }
    must(backward[k], "backward row")[totalNights] = true;
    for (let p = k - 1; p >= 0; p--) {
      const row = must(backward[p], "backward row");
      const next = must(backward[p + 1], "backward row");
      for (let s = 0; s <= totalNights; s++) {
        for (let n = must(lo[p], "lo"); n <= Math.min(must(hi[p], "hi"), totalNights - s); n++) {
          if (covers(p, s, n) && next[s + n]) {
            row[s] = true;
            break;
          }
        }
      }
    }
    return { forward, backward };
  };

  let r = reach();
  if (!must(must(r.backward[0], "backward row")[0], "cell")) return { ok: false };

  const priority = order
    .map((c, i) => ({ i, id: c.id, w: c.weight }))
    .sort((a, b) => b.w - a.w || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((x) => x.i);

  for (const p of priority) {
    const fwd = must(r.forward[p], "forward row");
    const bwd = must(r.backward[p + 1], "backward row");
    let best = -1;
    for (let s = 0; s <= totalNights; s++) {
      if (!fwd[s]) continue;
      for (let n = Math.min(must(hi[p], "hi"), totalNights - s); n >= must(lo[p], "lo"); n--) {
        if (covers(p, s, n) && bwd[s + n]) {
          best = Math.max(best, n);
          break;
        }
      }
    }
    lo[p] = best;
    hi[p] = best;
    r = reach();
  }

  return { ok: true, nights: lo };
}

/**
 * Allocates nights for `order` within outer window `[0, outerNights)`, aiming
 * for `targetNights` total nights. When `events` is empty, the route starts at
 * night 0 and ends at `targetNights`. When `events` is non-empty, fixed events
 * remain pinned to their exact nights and the route slides/contracts inward.
 */
export function allocateWindow(
  order: readonly AllocationCity[],
  outerNights: number,
  targetNights: number,
  events: readonly AllocationEvent[],
): WindowAllocationResult {
  const k = order.length;
  if (k === 0 || outerNights <= 0) return { ok: false };

  const sumMin = order.reduce((s, c) => s + c.minNights, 0);
  const sumMax = order.reduce((s, c) => s + Math.min(c.maxNights ?? outerNights, outerNights), 0);
  if (sumMin > outerNights) return { ok: false };

  const maxFeasible = Math.min(outerNights, sumMax);
  if (sumMin > maxFeasible) return { ok: false };

  const clampedTarget = Math.max(sumMin, Math.min(targetNights, maxFeasible));

  if (events.length === 0) {
    const r = allocateNights(order, clampedTarget, []);
    return r.ok ? { ok: true, startNight: 0, nights: r.nights } : { ok: false };
  }

  const earliestFirst = Math.min(...events.map((e) => e.firstNight));
  const latestLast = Math.max(...events.map((e) => e.lastNight));

  for (let total = clampedTarget; total <= maxFeasible; total++) {
    const minS = Math.max(0, latestLast + 1 - total);
    const maxS = Math.min(earliestFirst, outerNights - total);
    if (minS > maxS) continue;

    for (let s = minS; s <= maxS; s++) {
      const shifted = events.map((e) => ({
        cityId: e.cityId,
        firstNight: e.firstNight - s,
        lastNight: e.lastNight - s,
      }));
      const r = allocateNights(order, total, shifted);
      if (r.ok) return { ok: true, startNight: s, nights: r.nights };
    }
  }

  return { ok: false };
}
