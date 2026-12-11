import { describe, expect, it } from "vitest";
import { asiaDryRun, europeDryRun } from "@/domain/planner/catalog";
import { representativeStay } from "./stay";

describe("representativeStay", () => {
  it("centres a stay of the city's minimum nights in the trip window", () => {
    // 13 nights, Rome minimum 2: starts after 5 nights.
    expect(representativeStay(europeDryRun, "rome")).toEqual({ checkIn: "2026-12-15", checkOut: "2026-12-17" });
  });

  it("is the same for every call, so the hotel search is cached", () => {
    expect(representativeStay(europeDryRun, "paris")).toEqual(representativeStay(europeDryRun, "paris"));
  });

  it("never depends on the other cities or their order", () => {
    const reordered = { ...europeDryRun, cities: [...europeDryRun.cities].reverse(), statedOrder: ["paris", "rome", "barcelona"] };
    expect(representativeStay(reordered, "rome")).toEqual(representativeStay(europeDryRun, "rome"));
  });

  it("keeps a stay inside the window and between 2 and 5 nights", () => {
    const short = { ...europeDryRun, startDate: "2026-12-10", endDate: "2026-12-11" };
    expect(representativeStay(short, "rome")).toEqual({ checkIn: "2026-12-10", checkOut: "2026-12-11" });
    const long = { ...europeDryRun, cities: europeDryRun.cities.map((c) => ({ ...c, minNights: 9 })) };
    const s = representativeStay(long, "rome");
    expect((Date.parse(s.checkOut) - Date.parse(s.checkIn)) / 86_400_000).toBe(5);
  });

  it("prices a city with a fixed event for the event's dates", () => {
    const hk = { ...asiaDryRun, fixedEvents: [{ cityId: "hongkong", startDate: "2027-06-10", endDate: "2027-06-13" }] };
    expect(representativeStay(hk, "hongkong")).toEqual({ checkIn: "2027-06-10", checkOut: "2027-06-13" });
    // A one-day event still gets one night.
    expect(representativeStay(asiaDryRun, "hongkong")).toEqual({ checkIn: "2027-06-12", checkOut: "2027-06-13" });
  });
});
