import { describe, expect, it } from "vitest";
import type { TripWorkspaceView } from "@/server";
import { buildInviteCard } from "./invite-card";

function view(): TripWorkspaceView {
  return {
    trip: { id: "t1", name: "Asia 27", startDate: "2027-04-09", endDate: "2027-04-23", status: "planning", groupTargetMinor: 400000, baseCurrency: "CAD", stage: "suggest_and_rate" },
    viewerId: "u1",
    viewerRole: "coordinator",
    departureAirport: "YYZ",
    nights: 14,
    members: [
      { userId: "u1", name: "Maya Chen", initials: "MC", role: "coordinator", band: null },
      { userId: "u2", name: "Jin", initials: "J", role: "member", band: "2000 to 3000" },
    ],
    myBudget: { amountMinor: 123456 },
    countries: [
      {
        code: "JP", name: "Japan", status: "accepted", suggestedByName: "Jin",
        cities: [
          { id: "d1", name: "Tokyo, Japan", status: "accepted", mustVisit: true, fixedEvents: [{ id: "e1", label: "Concert", date: "2027-04-12", status: "accepted" }, { id: "e2", label: "Maybe", date: "2027-04-13", status: "suggested" }], responders: [{ name: "Jin" }], counts: { love_it: 1 } },
          { id: "d2", name: "Osaka", status: "suggested", mustVisit: false, fixedEvents: [] },
        ],
      },
      { code: "KR", name: "Korea", status: "suggested", cities: [] },
    ],
  } as unknown as TripWorkspaceView;
}

describe("buildInviteCard", () => {
  const card = buildInviteCard(view());

  it("carries the trip facts a friend would see", () => {
    expect(card).toMatchObject({ title: "Asia 27", inviter: "Maya Chen", startISO: "2027-04-09", endISO: "2027-04-23", nights: 14, airport: "YYZ", currency: "CAD" });
    expect(card.members).toEqual([{ name: "Maya Chen", initials: "MC" }, { name: "Jin", initials: "J" }]);
  });

  it("lists accepted countries and cities with must-visit and accepted events only", () => {
    expect(card.countries).toEqual([{ code: "JP", name: "Japan", cities: [{ name: "Tokyo", mustVisit: true, events: [{ label: "Concert", date: "2027-04-12" }] }] }]);
  });

  it("leaks nothing private: no budgets, bands, ids or answers", () => {
    const json = JSON.stringify(card);
    for (const secret of ["123456", "400000", "2000 to 3000", "u1", "u2", "d1", "band", "amountMinor", "love_it"]) expect(json).not.toContain(secret);
  });
});
