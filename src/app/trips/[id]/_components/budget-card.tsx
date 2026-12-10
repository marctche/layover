"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { bandLabel, type BudgetBand } from "@/domain/budget/bands";
import { saveBudgetAction } from "../actions";

interface Props {
  tripId: string;
  currency: string;
  /** Whole major units of the caller's own saved budget, or null. Never anyone else's. */
  savedMajor: number | null;
  savedBand: BudgetBand | null;
}

const MAX = 15000;
const STEP = 50;

/**
 * The caller's private exact budget: a slider and a number box kept in sync. The privacy line is
 * above the control, before anything is typed. Friends only ever see the band.
 */
export function BudgetCard({ tripId, currency, savedMajor, savedBand }: Props) {
  const [value, setValue] = useState(savedMajor ?? 2500);
  const [saved, setSaved] = useState(savedBand);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const save = () =>
    start(async () => {
      const res = await saveBudgetAction(tripId, currency, String(value));
      if (res.error) {
        setError(res.error);
        return;
      }
      setError(null);
      toast.success("Budget saved. Only you can see the amount.");
      setSaved(res.band ?? null);
    });

  return (
    <section aria-labelledby="budget-h" className="py-6">
      <h3 id="budget-h" className="text-base font-medium" style={{ fontStretch: "108%" }}>Your budget</h3>
      <p className="mt-1 max-w-[52ch] text-ink-2">
        Only you can see this amount. Your friends see just the range it falls in, never the number.
      </p>
      <div className="mt-4 flex items-center gap-4">
        <input
          type="range"
          aria-label="Budget slider"
          min={0}
          max={MAX}
          step={STEP}
          value={Math.min(value, MAX)}
          onChange={(e) => setValue(Number(e.target.value))}
          className="h-1 w-full max-w-sm accent-[var(--ink)]"
        />
        <label className="flex items-center gap-1.5">
          <span className="sr-only">Budget amount in {currency}</span>
          <input
            inputMode="numeric"
            className="field mono w-28 text-right"
            value={value}
            onChange={(e) => setValue(Math.max(0, Math.floor(Number(e.target.value.replace(/\D/g, "")) || 0)))}
          />
          <span className="mono text-xs text-ink-muted">{currency}</span>
        </label>
        <button type="button" className="btn btn-outline btn-sm" disabled={pending || value <= 0} onClick={save}>
          Save
        </button>
      </div>
      {saved ? <p className="mt-3 text-ink-muted">Everyone else sees: {bandLabel(saved, currency)}</p> : <p className="mt-3 text-ink-muted">Not set yet.</p>}
      {error ? <p role="alert" className="mt-2 text-[var(--danger)]">{error}</p> : null}
    </section>
  );
}
