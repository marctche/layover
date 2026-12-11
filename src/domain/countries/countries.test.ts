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

  it("resolves current codes, never the retired ones that share their names", () => {
    for (const code of ["FR", "GB", "RU", "RS", "BJ", "BF", "TL", "CD", "DE", "MM", "VN"]) expect(isCountryCode(code), code).toBe(true);
    for (const code of ["FX", "UK", "SU", "YU", "DY", "HV", "TP", "ZR"]) expect(isCountryCode(code), code).toBe(false);
    expect(countryCodeForName("France")).toBe("FR");
    expect(countryCodeForName("United Kingdom")).toBe("GB");
  });

  it("only knows codes that have catalog cities", () => {
    expect(isCountryCode("JP")).toBe(true);
    expect(isCountryCode("AQ")).toBe(false);
  });
});
