"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addCityCostAction, removeCityCostAction } from "../../actions";

type Category = "lodging" | "daily_spend";
type Scope = "shared" | "mine";

// Lodging is usually one booking for the group; a daily budget is what you spend yourself.
const DEFAULT_SCOPE: Record<Category, Scope> = { lodging: "shared", daily_spend: "mine" };

/** Add a price you found for this city. Scope follows the category until the member picks one. */
export function PriceForm({ tripId, destinationId, currency, min, max }: { tripId: string; destinationId: string; currency: string; min: string | null; max: string | null }) {
  const [category, setCategory] = useState<Category>("lodging");
  const [scope, setScope] = useState<Scope>(DEFAULT_SCOPE.lodging);
  const [amount, setAmount] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [pending, start] = useTransition();
  const lodging = category === "lodging";
  return (
    <form
      className="mt-4 grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await addCityCostAction(tripId, destinationId, { category, amount, scope, ...(lodging ? { checkIn, checkOut } : {}) });
          if (res.error) toast.error(res.error);
          else {
            toast.success("Price added.");
            setAmount("");
            setCheckIn("");
            setCheckOut("");
          }
        });
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="pc-category" className="label mb-1 block">What is it</label>
          <select
            id="pc-category"
            className="field"
            value={category}
            onChange={(e) => {
              const next = e.target.value as Category;
              setCategory(next);
              setScope(DEFAULT_SCOPE[next]);
            }}
          >
            <option value="lodging">Hotel for the stay</option>
            <option value="daily_spend">Daily spending</option>
          </select>
        </div>
        <div>
          <label htmlFor="pc-amount" className="label mb-1 block">{lodging ? `Total price (${currency})` : `Per day (${currency})`}</label>
          <input id="pc-amount" className="field" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={lodging ? "1200" : "90"} required />
        </div>
        {lodging ? (
          <>
            <div>
              <label htmlFor="pc-in" className="label mb-1 block">Check-in</label>
              <input id="pc-in" type="date" className="field" min={min ?? undefined} max={max ?? undefined} value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
            </div>
            <div>
              <label htmlFor="pc-out" className="label mb-1 block">Check-out</label>
              <input id="pc-out" type="date" className="field" min={min ?? undefined} max={max ?? undefined} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
            </div>
          </>
        ) : null}
      </div>
      <fieldset>
        <legend className="label mb-1">Who is it for</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2"><input type="radio" name="pc-scope" checked={scope === "shared"} onChange={() => setScope("shared")} />Everyone</label>
          <label className="flex items-center gap-2"><input type="radio" name="pc-scope" checked={scope === "mine"} onChange={() => setScope("mine")} />Only me</label>
        </div>
        <p className="mt-2 text-sm text-ink-muted">
          Enter the total you paid or found. Everyone: the whole hotel booking, split evenly across the group, and it replaces the estimate for all of you. Only me: what you pay, for example your own flight, and only your totals change. Add check-in and check-out so a hotel total is spread over its nights; without dates the amount counts as per night.
        </p>
      </fieldset>
      <div>
        <button type="submit" className="btn btn-outline" disabled={pending}>Add price</button>
      </div>
    </form>
  );
}

export function RemovePriceButton({ tripId, costId }: { tripId: string; costId: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await removeCityCostAction(tripId, costId);
          if (res.error) toast.error(res.error);
          else toast.success("Price removed.");
        })
      }
    >
      Remove
    </button>
  );
}
