"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { advanceStageAction } from "../actions";

/** The coordinator's one stage control: open ranking once the accepted cities are set. */
export function OpenRankingButton({ tripId }: { tripId: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-outline btn-sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await advanceStageAction(tripId);
          if (res.error) toast.error(res.error);
          else toast.success("Ranking is open. Everyone can order the cities now.");
        })
      }
    >
      Open ranking
    </button>
  );
}

/** The coordinator can move the group on to routes without waiting for every ranking. */
export function CompareRoutesButton({ tripId }: { tripId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-outline btn-sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await advanceStageAction(tripId);
          if (res.error) toast.error(res.error);
          else router.push(`/trips/${tripId}/routes`);
        })
      }
    >
      Compare routes now
    </button>
  );
}
