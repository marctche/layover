import { describe, expect, it } from "vitest";
import { tiers } from "./live-routes";

describe("tiers", () => {
  it("gives Low, Typical and High as whole-dollar text", () => {
    expect(tiers({ low: 284_400, typical: 400_000, high: 510_900 }, "USD")).toEqual({ low: "US$2,844", typical: "US$4,000", high: "US$5,109" });
  });
  it("is null when there is no spread or the typical sits outside it", () => {
    expect(tiers({ low: 100, typical: 100, high: 100 }, "USD")).toBeNull();
    expect(tiers({ low: 100, typical: 50, high: 200 }, "USD")).toBeNull();
    expect(tiers({ low: 100, typical: 300, high: 200 }, "USD")).toBeNull();
  });
});
