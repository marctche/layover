"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { FlagStamp } from "@/components/flag-stamp";
import { saveRankingAction } from "../actions";

export interface RankCity {
  id: string;
  name: string;
  countryCode: string | null;
  countryName: string;
}
type Zone = "love_it" | "sure" | "pass";
export type Board = Record<Zone, string[]>;

const ZONES: { zone: Zone; label: string; hint: string }[] = [
  { zone: "love_it", label: "Love it", hint: "Top priority" },
  { zone: "sure", label: "Sure", hint: "Happy to include" },
  { zone: "pass", label: "Pass", hint: "Skip if tight" },
];

/**
 * Three zones, cards ordered inside each. Mouse drag moves a card between or within zones; the
 * arrow buttons do the same from the keyboard and on touch (an Up from the top of a zone moves
 * the card to the end of the zone above). Order means how much you want a city, not travel order.
 * Every change saves the whole board in one call.
 */
export function RankBoard({ tripId, cities, initial }: { tripId: string; cities: RankCity[]; initial: Board }) {
  const [board, setBoard] = useState<Board>(initial);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Zone | null>(null);
  const [pending, start] = useTransition();
  const [status, setStatus] = useState("");
  const byId = new Map(cities.map((c) => [c.id, c]));

  const commit = (next: Board, say: string) => {
    const prev = board;
    setBoard(next);
    setStatus(say);
    start(async () => {
      const res = await saveRankingAction(tripId, next.love_it, next.sure, next.pass);
      if (res.error) {
        setBoard(prev);
        toast.error(res.error);
      }
    });
  };

  const place = (id: string, zone: Zone, index: number | null): Board => {
    const without: Board = { love_it: board.love_it.filter((x) => x !== id), sure: board.sure.filter((x) => x !== id), pass: board.pass.filter((x) => x !== id) };
    const list = [...without[zone]];
    list.splice(index ?? list.length, 0, id);
    return { ...without, [zone]: list };
  };

  const move = (id: string, zone: Zone, dir: -1 | 1) => {
    const i = board[zone].indexOf(id);
    const zi = ZONES.findIndex((z) => z.zone === zone);
    let target: Board | null = null;
    let where = "";
    if (dir === -1 && i > 0) {
      target = place(id, zone, i - 1);
      where = `${zone} position ${i}`;
    } else if (dir === 1 && i < board[zone].length - 1) {
      target = place(id, zone, i + 1);
      where = `${zone} position ${i + 2}`;
    } else if (dir === -1 && zi > 0) {
      target = place(id, ZONES[zi - 1]!.zone, null);
      where = ZONES[zi - 1]!.label;
    } else if (dir === 1 && zi < ZONES.length - 1) {
      target = place(id, ZONES[zi + 1]!.zone, 0);
      where = ZONES[zi + 1]!.label;
    }
    if (target) commit(target, `${byId.get(id)?.name.split(",")[0]} moved to ${where.replace("_", " ")}`);
  };

  return (
    <div>
      <p className="sr-only" role="status" aria-live="polite">{status}</p>
      {ZONES.map(({ zone, label, hint }) => (
        <section key={zone} className="mt-7" aria-label={label}>
          <div className="mb-2 flex items-baseline gap-3">
            <span aria-hidden="true" className={`answer-seg ${zone} inline-block h-[7px] w-6`} />
            <h3 className="text-base font-medium">{label}</h3>
            <span className="text-ink-muted">{hint}</span>
            <span className="mono ml-auto text-xs text-ink-muted">{board[zone].length} {board[zone].length === 1 ? "city" : "cities"}</span>
          </div>
          <ul
            className={`zone space-y-2 ${over === zone ? "is-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(zone);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              if (dragging) commit(place(dragging, zone, null), `${byId.get(dragging)?.name.split(",")[0]} moved to ${label}`);
              setDragging(null);
            }}
          >
            {board[zone].length === 0 ? <li className="py-3 text-center text-ink-muted">Drop a city here</li> : null}
            {board[zone].map((id, i) => {
              const c = byId.get(id)!;
              const first = zone === "love_it" && i === 0;
              const last = zone === "pass" && i === board.pass.length - 1;
              return (
                <li
                  key={id}
                  draggable
                  onDragStart={() => setDragging(id)}
                  onDragEnd={() => setDragging(null)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setOver(null);
                    if (dragging && dragging !== id) commit(place(dragging, zone, i), `${byId.get(dragging)?.name.split(",")[0]} moved to ${label}`);
                    setDragging(null);
                  }}
                  className={`rank-card ${dragging === id ? "is-dragging" : ""}`}
                  style={{ cursor: "grab" }}
                >
                  <span aria-hidden="true" className="text-ink-muted">⋮⋮</span>
                  <span className="mono badge">#{i + 1}</span>
                  {c.countryCode ? <FlagStamp code={c.countryCode} size={44} label="" /> : null}
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{c.name.split(",")[0]}</span>
                    <span className="block text-xs text-ink-muted">{c.countryName}</span>
                  </span>
                  <button type="button" className="btn btn-outline btn-icon" disabled={first || pending} aria-label={`Move ${c.name.split(",")[0]} up`} onClick={() => move(id, zone, -1)}>↑</button>
                  <button type="button" className="btn btn-outline btn-icon" disabled={last || pending} aria-label={`Move ${c.name.split(",")[0]} down`} onClick={() => move(id, zone, 1)}>↓</button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
