import type { TripInput } from "../trip/types";
import type { EvaluateError, StopSpec } from "./evaluate";

/** One change a traveler can ask for in the Lab. Applied to an ordered list of stops. */
export type LabEdit =
  | { type: "remove"; cityId: string }
  | { type: "nights"; cityId: string; nights: number }
  | { type: "add"; cityId: string; nights?: number; index?: number }
  | { type: "move"; cityId: string; toIndex: number }
  | { type: "swap"; cityId: string; withCityId: string };

export type ApplyEditsResult = { ok: true; stops: StopSpec[] } | { ok: false; errors: EvaluateError[] };

/**
 * Applies a batch of edits to a stop list without judging whether the result fits the dates; that
 * is `evaluateRoute`'s job. Cuts and trims go first and adds, restores, extensions and moves after,
 * so "remove Beijing and add Shenzhen" is judged as one trip, not as an add that has to fit alone.
 */
export function applyLabEdits(input: TripInput, stops: readonly StopSpec[], edits: readonly LabEdit[]): ApplyEditsResult {
  const nameOf = (id: string) => input.cities.find((c) => c.id === id)?.name ?? id;
  const errors: EvaluateError[] = [];
  let list: StopSpec[] = stops.map((s) => ({ ...s }));
  const has = (id: string) => list.some((s) => s.cityId === id);

  // Classified against the starting list, before any edit in the batch runs.
  const before = new Map(list.map((s) => [s.cityId, s.nights]));
  const isCut = (e: LabEdit) => e.type === "remove" || (e.type === "nights" && e.nights < (before.get(e.cityId) ?? Number.POSITIVE_INFINITY));

  const run = (batch: readonly LabEdit[]) => {
    for (const e of batch) {
      if (e.type === "add") {
        const city = input.cities.find((c) => c.id === e.cityId);
        if (!city) errors.push({ code: "unknown_city", message: `${e.cityId} is not one of this trip's cities.`, cityId: e.cityId });
        else if (has(e.cityId)) errors.push({ code: "duplicate_city", message: `${city.name} is already in the route.`, cityId: e.cityId });
        else {
          const last = list[list.length - 1];
          const defaultIndex = last && last.cityId === input.endCity ? list.length - 1 : list.length;
          const index = Math.max(0, Math.min(e.index ?? defaultIndex, list.length));
          list.splice(index, 0, { cityId: e.cityId, nights: e.nights ?? city.minNights });
        }
        continue;
      }
      if (!has(e.cityId)) {
        errors.push({ code: "unknown_city", message: `${nameOf(e.cityId)} is not in this route.`, cityId: e.cityId });
        continue;
      }
      if (e.type === "remove") list = list.filter((s) => s.cityId !== e.cityId);
      else if (e.type === "nights") list = list.map((s) => (s.cityId === e.cityId ? { ...s, nights: e.nights } : s));
      else if (e.type === "move") {
        const from = list.findIndex((s) => s.cityId === e.cityId);
        const [item] = list.splice(from, 1);
        list.splice(Math.max(0, Math.min(e.toIndex, list.length)), 0, item!);
      } else {
        const a = list.findIndex((s) => s.cityId === e.cityId);
        const b = list.findIndex((s) => s.cityId === e.withCityId);
        if (b < 0) errors.push({ code: "unknown_city", message: `${nameOf(e.withCityId)} is not in this route.`, cityId: e.withCityId });
        else [list[a], list[b]] = [list[b]!, list[a]!];
      }
    }
  };

  run(edits.filter(isCut));
  run(edits.filter((e) => !isCut(e)));
  return errors.length > 0 ? { ok: false, errors } : { ok: true, stops: list };
}
