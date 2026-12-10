"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { proposeFixedEventAction } from "../../actions";

/** A coordinator's event binds the plan at once; a member's is a request for the coordinator. */
export function EventForm({ tripId, destinationId, isCoordinator, min, max }: { tripId: string; destinationId: string; isCoordinator: boolean; min: string; max: string }) {
  const [label, setLabel] = useState("");
  const [date, setDate] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-3 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await proposeFixedEventAction(tripId, destinationId, label, date);
          if (res.error) toast.error(res.error);
          else {
            toast.success(isCoordinator ? "Fixed event added." : "Request sent to the coordinator.");
            setLabel("");
            setDate("");
          }
        });
      }}
    >
      <div>
        <label htmlFor="ev-label" className="label mb-1 block">Event</label>
        <input id="ev-label" className="field" maxLength={120} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Concert" required />
      </div>
      <div>
        <label htmlFor="ev-date" className="label mb-1 block">Date</label>
        <input id="ev-date" type="date" className="field" min={min} max={max} value={date} onChange={(e) => setDate(e.target.value)} required />
      </div>
      <button type="submit" className="btn btn-outline" disabled={pending}>{isCoordinator ? "Add fixed event" : "Request a fixed date"}</button>
    </form>
  );
}
