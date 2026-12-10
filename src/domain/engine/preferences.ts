import type { Preference, PreferenceBoard } from "../trip/types";

export interface CityBoardScore {
  weight: number;
  skip: boolean;
}

const ZONE_SPANS = {
  loveIt: [2.0, 1.0] as const,
  sure: [0.5, -0.5] as const,
  pass: [-1.0, -2.0] as const,
};

const SINGLE_ITEM_WEIGHT = {
  loveIt: 2.0,
  sure: 0.0,
  pass: -2.0,
} as const;

/**
 * Converts a traveler's three-zone preference board into per-city weights and
 * skip flags (Formula B). Pinned cities (mustInclude and fixedEvents) are
 * excluded before interpolation so they do not skew optional city weights.
 * Unplaced cities are omitted and default to weight 0, skip false.
 */
export function scorePreferenceBoard(
  board: Pick<PreferenceBoard, "loveIt" | "sure" | "pass">,
  pinnedCityIds: Iterable<string> = [],
): Record<string, CityBoardScore> {
  const pinned = new Set(pinnedCityIds);
  const result: Record<string, CityBoardScore> = {};

  for (const zone of ["loveIt", "sure", "pass"] as const) {
    const items = board[zone].filter((id) => !pinned.has(id));
    const n = items.length;
    if (n === 0) continue;
    const [hi, lo] = ZONE_SPANS[zone];
    const skip = zone === "pass";
    for (let i = 0; i < n; i++) {
      const id = items[i]!;
      const weight = n === 1 ? SINGLE_ITEM_WEIGHT[zone] : hi - ((hi - lo) * i) / (n - 1);
      result[id] = { weight, skip };
    }
  }
  return result;
}

/**
 * Builds a lookup of (travelerId, cityId) -> { weight, skip } from both
 * legacy integer preferences and three-zone preferenceBoards.
 * Pinned cities are excluded from preferenceBoards.
 */
export function resolvePreferenceScores(
  preferences: readonly Preference[],
  preferenceBoards: readonly PreferenceBoard[] | undefined,
  pinnedCityIds: Iterable<string>,
): Map<string, CityBoardScore> {
  const map = new Map<string, CityBoardScore>();
  for (const p of preferences) {
    map.set(`${p.travelerId}\u0000${p.cityId}`, { weight: p.score, skip: p.score === -2 });
  }
  if (preferenceBoards) {
    for (const board of preferenceBoards) {
      const scored = scorePreferenceBoard(board, pinnedCityIds);
      for (const [cityId, entry] of Object.entries(scored)) {
        map.set(`${board.travelerId}\u0000${cityId}`, entry);
      }
    }
  }
  return map;
}
