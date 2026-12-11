import { PlaneStamp } from "./invite-shell";

export interface InvitePreviewView {
  tripName: string;
  inviterName: string;
  memberCount: number;
  startDate: string | null;
  endDate: string | null;
  departureAirport: string | null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/** The invitation as a postcard: the message on the left, the stamp and address lines on the right. Shows only what the invite preview allows: trip, inviter, dates, count. */
export function InviteCard({ preview }: { preview: InvitePreviewView }) {
  const dates = preview.startDate && preview.endDate ? `${short(preview.startDate)} to ${short(preview.endDate)}, ${preview.endDate.slice(0, 4)}` : "Dates open";
  const n = preview.memberCount;
  return (
    <article className="postcard grid grid-cols-[minmax(0,1fr)_auto] gap-5 p-6 max-[460px]:grid-cols-1" aria-label={`Invitation to ${preview.tripName}`}>
      <div>
        <p className="label">{preview.inviterName ? `${preview.inviterName} invited you to` : "You are invited to"}</p>
        <h1 className="mt-1 text-[1.9rem] font-light leading-[1.1] tracking-[-0.015em]" style={{ fontStretch: "108%" }}>{preview.tripName}</h1>
        <p className="mt-4 text-ink-2">{dates}</p>
        {preview.departureAirport ? <p className="mt-0.5 text-ink-2">Flies out of <span className="mono font-semibold text-ink">{preview.departureAirport}</span></p> : null}
      </div>
      <div className="flex flex-col items-end gap-3 border-l border-dashed border-hairline-strong pl-5 max-[460px]:flex-row max-[460px]:items-center max-[460px]:border-l-0 max-[460px]:border-t max-[460px]:pl-0 max-[460px]:pt-4" aria-hidden="true">
        <PlaneStamp />
        <p className="mono text-xs text-ink-muted">{n} {n === 1 ? "traveler" : "travelers"}</p>
      </div>
    </article>
  );
}
