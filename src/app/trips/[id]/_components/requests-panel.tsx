"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import type { TripWorkspaceView } from "@/server";
import { reviewSuggestionAction } from "../actions";

/** Everything members have asked for that is not in the plan yet. Only the coordinator can act. */
export function RequestsPanel({ tripId, requests, canReview }: { tripId: string; requests: TripWorkspaceView["pendingRequests"]; canReview: boolean }) {
  const [pending, start] = useTransition();
  if (requests.length === 0) return null;
  const review = (kind: string, id: string, decision: "accept" | "dismiss") =>
    start(async () => {
      const res = await reviewSuggestionAction(tripId, kind, id, decision);
      if (res.error) toast.error(res.error);
      else toast.success(decision === "accept" ? "Accepted." : "Dismissed.");
    });
  return (
    <section id="requests" aria-labelledby="requests-h" className="scroll-mt-24">
      <h2 id="requests-h" className="headline">Requests</h2>
      <p className="mt-2 text-ink-2">{canReview ? "Accept what belongs in the plan. Members keep rating suggestions while you decide." : "The coordinator decides what enters the plan."}</p>
      <ul className="hairlines mt-4 border-y border-hairline">
        {requests.map((r) => (
          <li key={`${r.kind}-${r.id}`} className="flex flex-wrap items-center gap-3 py-3">
            <span className="badge">{r.kind === "fixed_event" ? "Fixed event" : r.kind === "country" ? "Country" : "City"}</span>
            <span className="font-medium">{r.label}</span>
            <span className="text-ink-muted">from {r.byName}</span>
            {canReview ? (
              <span className="ml-auto inline-flex gap-1">
                <button type="button" className="btn btn-outline btn-sm" disabled={pending} onClick={() => review(r.kind, r.id, "accept")}>Accept</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => review(r.kind, r.id, "dismiss")}>Dismiss</button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
