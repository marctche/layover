// Guard rails, not prices: a rough typical USD room-for-two rate for well-known cities, used only to
// reject answers that are plainly the wrong unit (per person, per stay, cents, 10x). A city that is not
// listed is checked against the global limits only. Never shown to users or used as an estimate.
const REFERENCE_TYPICAL_USD: Record<string, number> = {
  tokyo: 125,
  paris: 190,
  london: 200,
  "new york": 240,
  bangkok: 55,
  barcelona: 135,
  madrid: 125,
  lisbon: 120,
  rome: 150,
  milan: 160,
  berlin: 110,
  amsterdam: 190,
  prague: 100,
  vienna: 125,
  stockholm: 140,
  reykjavik: 170,
  istanbul: 85,
  seoul: 105,
  "hong kong": 150,
  sydney: 170,
  "mexico city": 85,
};

/** Typical must fall within this multiple range of the reference: halves (per person) and 4x (per stay) fall outside. */
const BAND = { min: 0.6, max: 1.8 } as const;

const normalize = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** The believable range for a typical rate in this city (label like "Tokyo, jp"), or null when unknown. */
export function referenceBand(city: string): { min: number; max: number } | null {
  const ref = REFERENCE_TYPICAL_USD[normalize(city.split(",")[0] ?? "")];
  return ref === undefined ? null : { min: Math.round(ref * BAND.min), max: Math.round(ref * BAND.max) };
}
