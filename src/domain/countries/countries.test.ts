import { describe, expect, it } from "vitest";
import { citiesInCountry, countryCodeForName, countryName, isCountryCode, searchCountries } from "./countries";

describe("countries", () => {
  it("maps catalog country names to ISO codes and back", () => {
    expect(countryCodeForName("Japan")).toBe("JP");
    expect(countryCodeForName("South Korea")).toBe("KR");
    expect(countryCodeForName("Hong Kong SAR China")).toBe("HK");
    expect(countryName("CN")).toBe("China");
  });

  it("searches by prefix of the name or any word, and ignores accents", () => {
    expect(searchCountries("jap").map((c) => c.code)).toEqual(["JP"]);
    expect(searchCountries("korea").map((c) => c.code)).toContain("KR");
    expect(searchCountries("turk").map((c) => c.code)).toContain("TR");
    expect(searchCountries("")).toEqual([]);
  });

  it("lists catalog cities strictly inside one country", () => {
    const jp = citiesInCountry("JP");
    expect(jp.length).toBeGreaterThan(5);
    expect(jp.every((c) => c.country === "Japan")).toBe(true);
    expect(jp.some((c) => c.name === "Tokyo")).toBe(true);
    expect(citiesInCountry("ZZ")).toEqual([]);
  });

  it("only knows codes that have catalog cities", () => {
    expect(isCountryCode("JP")).toBe(true);
    expect(isCountryCode("AQ")).toBe(false);
  });
});
