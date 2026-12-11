// PARKED, NOT WIRED. Not imported by app code. See README.md in this folder.
// SAMPLE DATA, NOT REAL PRICES. Every amount below is invented and round. It exists so the city page
// (city.js) can be rendered end to end. A live city page needs real quotes and real route data instead.
//
// Contents: the Asia '27 sample cities, flight legs and activities lifted from the removed demo fixture,
// then the model builder that turns a route plan into what city.js renders.

export const SAMPLE_CURRENCY = "CAD";
export type MemberId = "jordan" | "alex" | "casey" | "sam";

export interface SampleMember {
  id: MemberId;
  name: string;
  coordinator: boolean;
  hue: number;
  /** Private budget ceiling in whole dollars. Only the viewer's own is ever used. */
  ceiling: number;
}

export const MEMBERS: SampleMember[] = [
  { id: "jordan", name: "Jordan", coordinator: true, hue: 25, ceiling: 7500 },
  { id: "alex", name: "Alex", coordinator: false, hue: 250, ceiling: 7000 },
  { id: "casey", name: "Casey", coordinator: false, hue: 80, ceiling: 6800 },
  { id: "sam", name: "Sam", coordinator: false, hue: 165, ceiling: 6000 },
];

export const PRESENTER: MemberId = "sam";

export interface SampleCity {
  /** Short code shown beside the city and used in URLs. */
  code: string;
  id: string;
  name: string;
  cc: string;
  country: string;
  lng: number;
  lat: number;
  minNights: number;
  maxNights: number;
  /** Fixed-event cities and must-visit cities are never ranked. */
  pinned: boolean;
  /** Per person per night, whole dollars: low, typical, high. */
  lodging: [number, number, number];
  daily: [number, number, number];
  blurb: string;
  /** Postcard gradient hues for the city page header. */
  hues: [number, number];
  /** Set for a city a traveler proposed. It stays out of the engine until the coordinator accepts it. */
  proposedBy?: MemberId;
}

export const CITIES: SampleCity[] = [
  { code: "TYO", id: "tokyo", name: "Tokyo", cc: "JP", country: "Japan", lng: 139.69, lat: 35.69, minNights: 3, maxNights: 6, pinned: true, lodging: [35, 80, 180], daily: [40, 85, 150], blurb: "Neighbourhood after neighbourhood, each with its own pace.", hues: [20, 350] },
  { code: "SEL", id: "seoul", name: "Seoul", cc: "KR", country: "South Korea", lng: 126.98, lat: 37.57, minNights: 2, maxNights: 5, pinned: false, lodging: [25, 60, 140], daily: [30, 65, 120], blurb: "Palaces by day, late food markets by night.", hues: [250, 200] },
  { code: "BJS", id: "beijing", name: "Beijing", cc: "CN", country: "China", lng: 116.4, lat: 39.9, minNights: 2, maxNights: 5, pinned: false, lodging: [18, 45, 110], daily: [25, 50, 100], blurb: "Imperial scale, hutong lanes and a very long wall.", hues: [30, 60] },
  { code: "CKG", id: "chongqing", name: "Chongqing", cc: "CN", country: "China", lng: 106.55, lat: 29.56, minNights: 2, maxNights: 4, pinned: false, lodging: [15, 35, 80], daily: [20, 40, 80], blurb: "A mountain city of bridges, river views and hotpot.", hues: [160, 130] },
  { code: "SZX", id: "shenzhen", name: "Shenzhen", cc: "CN", country: "China", lng: 114.06, lat: 22.54, minNights: 2, maxNights: 4, pinned: false, lodging: [20, 45, 100], daily: [25, 45, 90], blurb: "Fast, young and a short train ride from Hong Kong.", hues: [200, 170] },
  { code: "HKG", id: "hong-kong", name: "Hong Kong", cc: "HK", country: "Hong Kong", lng: 114.17, lat: 22.32, minNights: 2, maxNights: 5, pinned: true, lodging: [35, 90, 200], daily: [40, 80, 150], blurb: "Harbour, hills and the wedding dinner that fixes the dates.", hues: [340, 310] },
  { code: "TPE", id: "taipei", name: "Taipei", cc: "TW", country: "Taiwan", lng: 121.56, lat: 25.04, minNights: 2, maxNights: 4, pinned: false, lodging: [22, 55, 130], daily: [25, 55, 110], blurb: "Night markets, hot springs and mountain tea within a metro ride.", hues: [190, 150], proposedBy: "casey" },
];

export const EVENT = { id: "hk-wedding", cityId: "hong-kong", startDate: "2027-04-23", endDate: "2027-04-23", label: "Wedding dinner" };

export const cityByCode = (code: string): SampleCity | undefined => CITIES.find((c) => c.code === code);
export const cityById = (id: string): SampleCity | undefined => CITIES.find((c) => c.id === id);

// ---------------------------------------------------------------- flights

/** Home to city (and back), whole dollars and minutes. */
const HOME_FLIGHTS: Record<string, [number, number]> = {
  tokyo: [800, 1480],
  seoul: [830, 1420],
  beijing: [810, 1350],
  chongqing: [1020, 1600],
  shenzhen: [1010, 1560],
  "hong-kong": [880, 1540],
  taipei: [860, 1500],
};

/** Between cities, symmetric: minutes, dollars, mode. */
const PAIRS: [string, string, number, number, "flight" | "train" | "bus"][] = [
  ["tokyo", "seoul", 150, 290, "flight"],
  ["tokyo", "beijing", 220, 480, "flight"],
  ["tokyo", "chongqing", 300, 640, "flight"],
  ["tokyo", "shenzhen", 330, 560, "flight"],
  ["tokyo", "hong-kong", 270, 540, "flight"],
  ["seoul", "beijing", 120, 270, "flight"],
  ["seoul", "chongqing", 220, 440, "flight"],
  ["seoul", "shenzhen", 230, 410, "flight"],
  ["seoul", "hong-kong", 230, 390, "flight"],
  ["beijing", "chongqing", 180, 240, "flight"],
  ["beijing", "shenzhen", 210, 270, "flight"],
  ["beijing", "hong-kong", 220, 300, "flight"],
  ["chongqing", "shenzhen", 120, 160, "flight"],
  ["chongqing", "hong-kong", 140, 200, "flight"],
  ["shenzhen", "hong-kong", 40, 25, "train"],
  ["tokyo", "taipei", 215, 360, "flight"],
  ["seoul", "taipei", 160, 310, "flight"],
  ["beijing", "taipei", 200, 330, "flight"],
  ["chongqing", "taipei", 170, 260, "flight"],
  ["shenzhen", "taipei", 90, 150, "flight"],
  ["hong-kong", "taipei", 100, 140, "flight"],
];

export interface FixtureLeg {
  from: string;
  to: string;
  minutes: number;
  dollars: number;
  mode: "flight" | "train" | "bus";
}

export function fixtureLegs(): FixtureLeg[] {
  const out: FixtureLeg[] = [];
  for (const [id, [mins, dollars]] of Object.entries(HOME_FLIGHTS)) {
    out.push({ from: "home", to: id, minutes: mins, dollars, mode: "flight" }, { from: id, to: "home", minutes: mins, dollars: dollars + 40, mode: "flight" });
  }
  for (const [a, b, minutes, dollars, mode] of PAIRS) {
    out.push({ from: a, to: b, minutes, dollars, mode }, { from: b, to: a, minutes, dollars, mode });
  }
  return out;
}

// ---------------------------------------------------------------- rankings
// ---------------------------------------------------------------- things to do

export type Category = "Food" | "Sights" | "Culture" | "Outdoors" | "Nightlife" | "Shopping";

export interface Activity {
  id: string;
  name: string;
  category: Category;
  hours: number;
  /** Rough cost per person, whole dollars. */
  cost: number;
  area: string;
  /** Soft gradient pair so cards read as postcards without any image. */
  hue: number;
}

const a = (id: string, name: string, category: Category, hours: number, cost: number, area: string, hue: number): Activity => ({ id, name, category, hours, cost, area, hue });

export const ACTIVITIES: Record<string, Activity[]> = {
  tokyo: [
    a("tyo-1", "Senso-ji and Asakusa lanes", "Culture", 3, 0, "Asakusa", 25),
    a("tyo-2", "Tsukiji outer market breakfast", "Food", 2, 35, "Tsukiji", 15),
    a("tyo-3", "Shibuya crossing and Sky view", "Sights", 2, 25, "Shibuya", 280),
    a("tyo-4", "Meiji Shrine forest walk", "Outdoors", 2, 0, "Harajuku", 140),
    a("tyo-5", "teamLab digital art museum", "Culture", 3, 45, "Toyosu", 300),
    a("tyo-6", "Izakaya crawl in Omoide Yokocho", "Nightlife", 3, 55, "Shinjuku", 345),
    a("tyo-7", "Akihabara arcades and shops", "Shopping", 3, 40, "Akihabara", 200),
    a("tyo-8", "Day trip to Kamakura", "Outdoors", 8, 30, "Kamakura", 170),
  ],
  seoul: [
    a("sel-1", "Gyeongbokgung Palace and guard change", "Culture", 3, 5, "Jongno", 40),
    a("sel-2", "Bukchon hanok village walk", "Sights", 2, 0, "Bukchon", 20),
    a("sel-3", "Gwangjang Market street food", "Food", 2, 25, "Jongno", 10),
    a("sel-4", "Namsan Tower at sunset", "Sights", 3, 15, "Namsan", 330),
    a("sel-5", "Korean BBQ dinner in Mapo", "Food", 2, 45, "Mapo", 5),
    a("sel-6", "Hongdae live music night", "Nightlife", 3, 30, "Hongdae", 290),
    a("sel-7", "Han River evening picnic", "Outdoors", 2, 20, "Yeouido", 190),
    a("sel-8", "Myeongdong skincare shopping", "Shopping", 2, 50, "Myeongdong", 350),
  ],
  beijing: [
    a("bjs-1", "Forbidden City early entry", "Culture", 4, 15, "Dongcheng", 15),
    a("bjs-2", "Great Wall at Mutianyu", "Outdoors", 7, 60, "Huairou", 130),
    a("bjs-3", "Temple of Heaven morning park", "Sights", 2, 5, "Dongcheng", 100),
    a("bjs-4", "Peking duck dinner", "Food", 2, 55, "Dongcheng", 25),
    a("bjs-5", "Hutong tour by bike", "Culture", 3, 25, "Nanluoguxiang", 60),
    a("bjs-6", "798 Art Zone galleries", "Culture", 3, 10, "Chaoyang", 270),
    a("bjs-7", "Houhai lake bars", "Nightlife", 3, 30, "Shichahai", 310),
    a("bjs-8", "Silk Market bargaining", "Shopping", 2, 30, "Chaoyang", 340),
  ],
  chongqing: [
    a("ckg-1", "Hongya Cave at night", "Sights", 2, 5, "Yuzhong", 20),
    a("ckg-2", "Hotpot dinner, extra spicy", "Food", 2, 30, "Jiefangbei", 5),
    a("ckg-3", "Yangtze cable car crossing", "Sights", 1, 10, "Yuzhong", 210),
    a("ckg-4", "Ciqikou old town", "Culture", 3, 5, "Shapingba", 45),
    a("ckg-5", "Liziba light rail through a building", "Sights", 1, 5, "Yuzhong", 280),
    a("ckg-6", "Noodle breakfast crawl", "Food", 2, 12, "Yuzhong", 35),
    a("ckg-7", "Dazu Rock Carvings day trip", "Culture", 8, 45, "Dazu", 90),
    a("ckg-8", "Riverside tea house evening", "Nightlife", 2, 15, "Nan'an", 150),
  ],
  shenzhen: [
    a("szx-1", "Dafen Oil Painting Village", "Culture", 3, 5, "Longgang", 25),
    a("szx-2", "OCT Loft creative district", "Shopping", 3, 15, "Nanshan", 300),
    a("szx-3", "Shekou seafood dinner", "Food", 2, 40, "Shekou", 10),
    a("szx-4", "Lianhuashan Park sunrise hike", "Outdoors", 3, 0, "Futian", 140),
    a("szx-5", "Window of the World", "Sights", 4, 35, "Nanshan", 200),
    a("szx-6", "Huaqiangbei electronics market", "Shopping", 3, 20, "Futian", 220),
    a("szx-7", "Dapeng old fort and beach", "Outdoors", 6, 25, "Dapeng", 190),
    a("szx-8", "Rooftop bars in Nanshan", "Nightlife", 3, 45, "Nanshan", 325),
  ],
  taipei: [
    a("tpe-1", "Shilin night market", "Food", 3, 25, "Shilin", 20),
    a("tpe-2", "Taipei 101 observatory", "Sights", 2, 30, "Xinyi", 280),
    a("tpe-3", "Beitou hot spring soak", "Outdoors", 3, 20, "Beitou", 160),
    a("tpe-4", "National Palace Museum", "Culture", 3, 20, "Shilin", 40),
    a("tpe-5", "Elephant Mountain sunset hike", "Outdoors", 2, 0, "Xinyi", 135),
    a("tpe-6", "Din Tai Fung dumplings", "Food", 2, 30, "Xinyi", 10),
    a("tpe-7", "Jiufen old street day trip", "Culture", 6, 35, "Jiufen", 60),
    a("tpe-8", "Ximending streets and bubble tea", "Shopping", 3, 20, "Ximending", 330),
  ],
  "hong-kong": [
    a("hkg-1", "Victoria Peak at dusk", "Sights", 3, 20, "Central", 280),
    a("hkg-2", "Star Ferry across the harbour", "Sights", 1, 3, "Tsim Sha Tsui", 205),
    a("hkg-3", "Dim sum in Sham Shui Po", "Food", 2, 25, "Sham Shui Po", 15),
    a("hkg-4", "Tai O fishing village day", "Outdoors", 6, 30, "Lantau", 170),
    a("hkg-5", "Temple Street night market", "Nightlife", 3, 25, "Yau Ma Tei", 340),
    a("hkg-6", "Big Buddha and cable car", "Culture", 5, 45, "Lantau", 60),
    a("hkg-7", "Dragon's Back ridge hike", "Outdoors", 4, 5, "Shek O", 135),
    a("hkg-8", "Mong Kok street shopping", "Shopping", 3, 30, "Mong Kok", 300),
  ],
};

export const activityById = (cityId: string, id: string): Activity | undefined => ACTIVITIES[cityId]?.find((x) => x.id === id);

export interface Suggestion {
  id: string;
  /** The activity one click adds. */
  activityId: string;
  text: string;
}

/** Quiet nudges for a selected day. Plain templates: nothing here is generated live. */
export const SUGGESTIONS: Record<string, Suggestion[]> = {
  tokyo: [
    { id: "tyo-s1", activityId: "tyo-6", text: "Free evening: izakaya crawl in Shinjuku?" },
    { id: "tyo-s2", activityId: "tyo-2", text: "Early start: Tsukiji market for breakfast?" },
    { id: "tyo-s3", activityId: "tyo-4", text: "Quiet afternoon: walk the Meiji Shrine forest?" },
  ],
  seoul: [
    { id: "sel-s1", activityId: "sel-6", text: "Free evening: live music in Hongdae?" },
    { id: "sel-s2", activityId: "sel-3", text: "Lunch gap: Gwangjang Market is a short walk away." },
    { id: "sel-s3", activityId: "sel-4", text: "Clear weather: Namsan Tower at sunset?" },
  ],
  beijing: [
    { id: "bjs-s1", activityId: "bjs-4", text: "Free evening: Peking duck near the hutongs?" },
    { id: "bjs-s2", activityId: "bjs-3", text: "Cool morning: Temple of Heaven park is calm before 9." },
    { id: "bjs-s3", activityId: "bjs-7", text: "Late night: Houhai lake bars are open until 2?" },
  ],
  chongqing: [
    { id: "ckg-s1", activityId: "ckg-1", text: "Free evening: Hongya Cave lights up after dark." },
    { id: "ckg-s2", activityId: "ckg-2", text: "Dinner gap: hotpot is the local answer." },
    { id: "ckg-s3", activityId: "ckg-6", text: "Early start: noodle breakfast crawl?" },
  ],
  shenzhen: [
    { id: "szx-s1", activityId: "szx-3", text: "Free evening: seafood dinner in Shekou?" },
    { id: "szx-s2", activityId: "szx-4", text: "Cool morning: sunrise hike in Lianhuashan?" },
    { id: "szx-s3", activityId: "szx-8", text: "Late night: rooftop bars in Nanshan?" },
  ],
  taipei: [
    { id: "tpe-s1", activityId: "tpe-1", text: "Free evening: Shilin night market?" },
    { id: "tpe-s2", activityId: "tpe-3", text: "Quiet afternoon: soak in Beitou?" },
    { id: "tpe-s3", activityId: "tpe-5", text: "Clear weather: Elephant Mountain at sunset?" },
  ],
  "hong-kong": [
    { id: "hkg-s1", activityId: "hkg-5", text: "Free evening: Temple Street night market nearby?" },
    { id: "hkg-s2", activityId: "hkg-3", text: "Lunch gap: dim sum in Sham Shui Po?" },
    { id: "hkg-s3", activityId: "hkg-2", text: "Short on time: the Star Ferry is a 10 minute ride." },
  ],
};

// ---------------------------------------------------------------- city model

// TODO(live): RoutePlanLike should come from the real saved route (see src/ui/v11/live-routes.ts). Plans and
// dismissed suggestions need a per-traveler table (none exists yet). Cost tiers need live lodging and daily quotes.
export interface RoutePlanLike {
  stops: { cityId: string; nights: number; checkIn: string; checkOut: string }[];
}

export interface CityModelInput {
  /** Candidate routes, leading first. */
  plans: RoutePlanLike[];
  stage: string;
  /** Saved day plans keyed "cityId|isoDate" to activity ids. */
  plans_by_day: Record<string, string[]>;
  dismissed: string[];
  /** Set while the city is a proposal waiting on the coordinator. */
  proposal: { by: string; coordinator: string; canAnswer: boolean } | null;
  /** Other cities in the plan, for the neighbour links. */
  activeCities: SampleCity[];
}

export interface CityDay {
  iso: string;
  weekday: string;
  label: string;
  /** The fixed event that falls on this night, if any. */
  fixed: string | null;
}

export interface CityModel {
  city: Pick<SampleCity, "code" | "id" | "name" | "country" | "cc" | "blurb" | "hues">;
  /** Null when no route includes the city. */
  route: { n: number; checkIn: string; checkOut: string; nights: number; dates: string } | null;
  days: CityDay[];
  /** Per person, whole dollars, for the whole stay. Low, Typical, High. */
  cost: {
    nights: number;
    lodging: [number, number, number];
    daily: [number, number, number];
    transport: { amount: number; text: string };
    currency: string;
  };
  activities: Activity[];
  suggestions: Suggestion[];
  plans: Record<string, string[]>;
  dismissed: string[];
  neighbours: { code: string; name: string }[];
  proposal: { by: string; coordinator: string; canAnswer: boolean } | null;
  stage: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const label = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

export function buildCityModel(code: string, input: CityModelInput): CityModel | null {
  const city = cityByCode(code);
  if (!city) return null;
  const at = input.plans.findIndex((p) => p.stops.some((s) => s.cityId === city.id));
  const plan = at >= 0 ? input.plans[at]! : null;
  const stopIdx = plan ? plan.stops.findIndex((s) => s.cityId === city.id) : -1;
  const stop = plan && stopIdx >= 0 ? plan.stops[stopIdx]! : null;
  const nights = stop ? stop.nights : city.minNights;

  const days: CityDay[] = [];
  if (stop) {
    for (let i = 0; i < stop.nights; i++) {
      const iso = addDays(stop.checkIn, i);
      const d = new Date(`${iso}T00:00:00Z`);
      days.push({ iso, weekday: WEEKDAYS[d.getUTCDay()]!, label: label(iso), fixed: city.id === EVENT.cityId && iso >= EVENT.startDate && iso <= EVENT.endDate ? EVENT.label : null });
    }
  }

  // Transport in: the leg into this city on that route, else the flight from home when it is the first stop.
  const from = stop && stopIdx > 0 ? plan!.stops[stopIdx - 1]!.cityId : "home";
  const leg = fixtureLegs().find((l) => l.from === from && l.to === city.id);
  const fromName = from === "home" ? "Toronto" : CITIES.find((c) => c.id === from)?.name ?? from;
  const transport = { amount: leg?.dollars ?? 0, text: leg ? `${leg.mode === "train" ? "Train" : "Flight"} from ${fromName}` : "No transfer on this route" };

  const scale = (t: [number, number, number]): [number, number, number] => [t[0] * nights, t[1] * nights, t[2] * nights];
  return {
    city: { code: city.code, id: city.id, name: city.name, country: city.country, cc: city.cc, blurb: city.blurb, hues: city.hues },
    route: stop ? { n: at + 1, checkIn: stop.checkIn, checkOut: stop.checkOut, nights: stop.nights, dates: `${label(stop.checkIn)} to ${label(stop.checkOut)}` } : null,
    days,
    cost: { nights, lodging: scale(city.lodging), daily: scale(city.daily), transport, currency: SAMPLE_CURRENCY },
    activities: ACTIVITIES[city.id] ?? [],
    suggestions: SUGGESTIONS[city.id] ?? [],
    plans: Object.fromEntries(Object.entries(input.plans_by_day).filter(([k]) => k.startsWith(`${city.id}|`))),
    dismissed: input.dismissed.filter((k) => k.startsWith(`${city.id}|`)),
    proposal: input.proposal,
    neighbours: input.activeCities.filter((c) => c.id !== city.id).map((c) => ({ code: c.code, name: c.name })),
    stage: input.stage,
  };
}
