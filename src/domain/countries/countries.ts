// Countries from the bundled city catalog. The catalog stores English region names (built with
// Intl.DisplayNames), so the ISO 3166 alpha-2 code is recovered by inverting that same lookup.
import cities from "@/data/cities.json";
import { normalize, type City } from "@/domain/cities/search";

export interface Country {
  code: string;
  name: string;
}

const CATALOG = cities as City[];

const regionNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });

// Retired ISO codes still resolve in Intl.DisplayNames and share English names with their successors
// (FX with FR, UK with GB), so the inversion below would let them win. They are never real countries.
const RETIRED = new Set(["AN", "BU", "CS", "DD", "DY", "FX", "HV", "NH", "RH", "SU", "TP", "UK", "VD", "YD", "YU", "ZR"]);

const codeByName = new Map<string, string>();
for (let a = 65; a <= 90; a++) {
  for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b);
    if (RETIRED.has(code)) continue;
    const name = regionNames.of(code);
    if (name && name !== code) codeByName.set(name, code);
  }
}

const COUNTRIES: Country[] = [...new Set(CATALOG.map((c) => c.country))]
  .flatMap((name) => {
    const code = codeByName.get(name);
    return code ? [{ code, name }] : [];
  })
  .sort((x, y) => x.name.localeCompare(y.name, "en"));

const byCode = new Map(COUNTRIES.map((c) => [c.code, c]));

export const isCountryCode = (code: string): boolean => byCode.has(code);

export function countryName(code: string): string {
  return byCode.get(code)?.name ?? code;
}

export function countryCodeForName(name: string): string | null {
  return codeByName.get(name) ?? null;
}

/** Substring match at the start of the name or any word of it. Empty query gives no results. */
export function searchCountries(query: string, limit = 8): Country[] {
  const q = normalize(query);
  if (q === "") return [];
  const out: Country[] = [];
  for (const c of COUNTRIES) {
    const n = normalize(c.name);
    if (n.startsWith(q) || n.includes(` ${q}`)) {
      out.push(c);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** Catalog cities of one country, most populous first (the catalog is sorted that way). */
export function citiesInCountry(code: string, limit = 40): City[] {
  const name = byCode.get(code)?.name;
  if (!name) return [];
  return CATALOG.filter((c) => c.country === name).slice(0, limit);
}

/** The country code of a "Name, Country" label from the catalog, or null. */
export function countryCodeOfCity(city: Pick<City, "country">): string | null {
  return codeByName.get(city.country) ?? null;
}

/** A catalog city by its GeoNames id, or null. The catalog is the only source of coordinates. */
export function findCatalogCity(id: string): City | null {
  return CATALOG.find((c) => c.id === id) ?? null;
}
