"use client";

import Link from "next/link";
import { useState } from "react";
import { FlagStamp } from "@/components/flag-stamp";
import type { NextStep } from "@/server";

interface Props {
  steps: NextStep[];
  viewerName: string;
  dateLine: string;
}

const verb = (s: NextStep) => {
  const n = s.cityIds.length;
  return s.kind === "rate" ? `Rate ${n} new ${n === 1 ? "city" : "cities"}` : `Rank ${n} ${n === 1 ? "city" : "cities"}`;
};

function Card({ step, viewerName, dateLine, index, total, onCycle }: { step: NextStep; viewerName: string; dateLine: string; index: number; total: number; onCycle?: () => void }) {
  return (
    <div className="grid min-h-[216px] gap-5 p-5 sm:grid-cols-[1fr_auto]">
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <p className="label">Your next step</p>
          {total > 1 ? (
            <button type="button" onClick={onCycle} className="badge mono" aria-label={`${step.countryName}, ${index + 1} of ${total}. Show the next country`}>
              {step.countryName} · {index + 1}/{total}
            </button>
          ) : null}
        </div>
        <p className="title mt-1">{verb(step)}</p>
        <p className="mt-1 text-ink-muted">
          In {step.countryName} · {step.kind === "rate" ? "Love it, Sure or Pass." : "Order them by how much you want them."}
        </p>
        <ul className="hairlines mt-3 border-y border-hairline">
          {step.cityNames.slice(0, 3).map((n) => (
            <li key={n} className="py-2">{n.split(",")[0]}</li>
          ))}
          {step.cityNames.length > 3 ? <li className="py-2 text-ink-muted">and {step.cityNames.length - 3} more</li> : null}
        </ul>
        <Link href={step.href} className="btn btn-primary mt-4">
          {step.kind === "rate" ? "Rate cities" : "Rank cities"}
          <span aria-hidden="true">→</span>
        </Link>
      </div>
      <div className="hidden w-[106px] flex-col justify-between border-l border-hairline pl-4 sm:flex">
        <div className="flex justify-end">{step.countryCode ? <FlagStamp code={step.countryCode} size={58} label={`Flag of ${step.countryName}`} /> : null}</div>
        <div className="mt-4 text-[0.8125rem] text-ink-2">
          <p className="border-b border-hairline pb-1">{viewerName}</p>
          <p className="border-b border-hairline py-1">{step.countryName}</p>
          <p className="pt-1">{dateLine}</p>
        </div>
      </div>
    </div>
  );
}

/**
 * One white postcard per country with something waiting on the viewer. With two or more, they
 * sit in a physical stack; hovering fans the stack inside its reserved padding, and clicking a
 * peeking card brings that country to the front.
 */
export function NextStepDeck({ steps, viewerName, dateLine }: Props) {
  const [front, setFront] = useState(0);
  const [fanned, setFanned] = useState(false);

  if (steps.length === 1) {
    return (
      <div className="postcard" id="next-step">
        <Card step={steps[0]!} viewerName={viewerName} dateLine={dateLine} index={0} total={1} />
      </div>
    );
  }

  // Cards in visual order, front first.
  const order = steps.map((_, i) => (front + i) % steps.length);
  return (
    <div
      id="next-step"
      className="pstack"
      onMouseEnter={() => setFanned(true)}
      onMouseLeave={() => setFanned(false)}
      onFocus={() => setFanned(true)}
      onBlur={() => setFanned(false)}
    >
      {order
        .map((stepIndex, pos) => ({ stepIndex, pos }))
        .reverse()
        .map(({ stepIndex, pos }) => {
          const step = steps[stepIndex]!;
          const rest = [{ x: 0, y: 0, r: 0 }, { x: 6, y: -8, r: 0.85 }, { x: 12, y: -16, r: 1.7 }][Math.min(pos, 2)]!;
          const fan = [{ x: 0, y: 0, r: 0 }, { x: 10, y: -20, r: 1.4 }, { x: 18, y: -36, r: 2.6 }][Math.min(pos, 2)]!;
          const t = fanned ? fan : rest;
          return (
            <div
              key={step.countryCode || "other"}
              className="pcard postcard"
              style={{ zIndex: steps.length - pos, transform: `translate(${t.x}px, ${t.y}px) rotate(${t.r}deg)`, cursor: pos === 0 ? "default" : "pointer" }}
              onClick={pos === 0 ? undefined : () => setFront(stepIndex)}
              aria-hidden={pos === 0 ? undefined : true}
            >
              <Card step={step} viewerName={viewerName} dateLine={dateLine} index={stepIndex} total={steps.length} onCycle={() => setFront((stepIndex + 1) % steps.length)} />
              {pos !== 0 ? <div className="absolute inset-0 rounded-xl" style={{ pointerEvents: "none" }} /> : null}
            </div>
          );
        })}
    </div>
  );
}
