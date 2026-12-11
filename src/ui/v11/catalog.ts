import { citiesInCountry, isCountryCode } from "@/domain/countries/countries";
import { ServiceError } from "@/server";

/**
 * Turns the setup page's city names (its own catalog keys, with " (XX)" appended when a name repeats)
 * into catalog ids inside the stated country. Coordinates and countries then come from our data only.
 */
export function resolveCatalogId(countryCode: string, pageName: string): string {
  if (!isCountryCode(countryCode)) throw new ServiceError("invalid_input", "Choose a country from the list.");
  const bare = pageName.replace(/\s\([A-Z]{2}\)$/, "");
  const catalog = citiesInCountry(countryCode, Number.MAX_SAFE_INTEGER);
  const hit = catalog.find((c) => c.name === bare) ?? catalog.find((c) => c.asciiName === bare);
  if (!hit) throw new ServiceError("invalid_input", "Choose cities from inside the countries you picked.");
  return hit.id;
}
