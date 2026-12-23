import type { Fuel } from "../lib/fuels";
import type { Catalogue, Feed, Quote, Site } from "./feed";

// Fuel Prices QLD Direct API (OUT) v1.7. Never accept a host from the caller.
const HOST = "https://fppdirectapi-prod.fuelpricesqld.com.au";
const COUNTRY = "?countryId=21";
const QUEENSLAND = COUNTRY + "&geoRegionLevel=3&geoRegionId=1";
const TIMEOUT = 15_000;

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function invalid(collection: string): never {
  throw new Error(`Queensland fuel feed returned no usable ${collection} data.`);
}

function rows(payload: unknown, key: string): Row[] {
  const list = isRow(payload) ? payload[key] : payload;
  if (!Array.isArray(list)) invalid(key);
  const records = list.filter(isRow);
  if (!records.length) invalid(key);
  return records;
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function numeric(value: unknown): number {
  if (typeof value === "number") return value;
  const raw = text(value);
  return /^-?\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : NaN;
}

function id(value: unknown) {
  const n = numeric(value);
  return Number.isSafeInteger(n) && n > 0 ? String(n) : "";
}

function grade(value: unknown): Fuel | undefined {
  // Match complete names from the supplied catalogue. Do not guess the octane
  // of an unspecified premium or turn a mixed label into regular unleaded.
  const name = text(value)
    .toUpperCase()
    .replace(/[\s()-]/g, "");
  const premium = /^(?:P?ULP|(?:PREMIUM)?UNLEADED|PREMIUM|P|U)(95(?:\/96)?|96|98)(?:RON)?$/.exec(
    name,
  );
  if (premium) return premium[1] === "98" ? "P98" : "P95";
  switch (name) {
    case "E10":
    case "UNLEADEDE10":
    case "E10UNLEADED":
      return "E10";
    case "UNLEADED":
    case "UNLEADED91":
    case "UNLEADED91RON":
    case "U91":
    case "ULP":
    case "ULP91":
      return "U91";
    case "DIESEL":
      return "Diesel";
    case "PREMIUMDIESEL":
    case "DIESELPREMIUM":
      return "PremiumDiesel";
    case "LPG":
    case "LPGAS":
    case "AUTOGAS":
      return "LPG";
    case "E85":
      return "E85";
    case "OPAL":
    case "OPAL91":
      return "Opal";
  }
}

function catalogue(brands: Row[], regions: Row[], fuels: Row[], sites: Row[]): Catalogue {
  const names = new Map<string, string>();
  for (const row of brands) {
    const key = id(row.BrandId);
    if (key && text(row.Name)) names.set(key, text(row.Name));
  }
  if (!names.size) invalid("Brands");

  // Region IDs are scoped by level. A city or state can share a suburb's ID.
  const suburbs = new Map<string, string>();
  for (const row of regions) {
    const key = id(row.GeoRegionId);
    if (numeric(row.GeoRegionLevel) === 1 && key && text(row.Name)) {
      suburbs.set(key, text(row.Name));
    }
  }
  if (!suburbs.size) invalid("GeographicRegions");

  const grades: Catalogue["fuels"] = {};
  for (const row of fuels) {
    const key = id(row.FuelId);
    const fuel = grade(row.Name);
    if (!key || !fuel) continue;
    if (grades[key] && grades[key] !== fuel) invalid("Fuels");
    grades[key] = fuel;
  }
  if (!Object.keys(grades).length) invalid("Fuels");

  const locations = new Map<string, Site>();
  for (const row of sites) {
    if (row.G3 != null && numeric(row.G3) !== 1) continue;
    const key = id(row.S);
    const name = text(row.N);
    const lat = numeric(row.Lat);
    const lng = numeric(row.Lng);
    if (!key || !name || !(lat >= -90 && lat < 0 && lng > 0 && lng <= 180)) continue;
    locations.set(key, {
      id: key,
      name,
      lat,
      lng,
      address: text(row.A),
      postcode: text(row.P) || id(row.P),
      brand: names.get(id(row.B)) ?? "",
      suburb: suburbs.get(id(row.G1)) ?? text(row.Suburb),
    });
  }
  if (!locations.size) invalid("S");
  return { sites: [...locations.values()], fuels: grades };
}

// The feed's TransactionDateUtc examples omit Z. Do not parse them as server-local
// times. Round-trip the calendar part because Date.parse normalises 30 February.
function timestamp(value: unknown) {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d{1,7})?(Z|[+-]\d{2}:\d{2})?$/.exec(
    text(value),
  );
  if (!match) return NaN;
  const [, date, time, fraction = "", zone = "Z"] = match;
  const wall = date + "T" + time;
  const utc = new Date(wall + "Z");
  if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 19) !== wall) return NaN;
  return Date.parse(wall + fraction + zone);
}

function quotes(records: Row[], { sites, fuels }: Catalogue): Quote[] {
  const known = new Set(sites.map((s) => s.id));
  const now = Date.now();
  const result: Quote[] = [];
  for (const row of records) {
    const siteId = id(row.SiteId);
    const fuel = fuels[id(row.FuelId)];
    if (!known.has(siteId) || !fuel) continue;
    const price = numeric(row.Price);
    const reportedAt = timestamp(row.TransactionDateUtc);
    if (!(reportedAt > 0 && reportedAt <= now)) continue;
    if (!Number.isInteger(price) || (price !== 9999 && (price < 500 || price > 5000))) continue;
    result.push({ siteId, grade: fuel, tenths: price === 9999 ? null : price, reportedAt });
  }
  if (!result.length) invalid("SitePrices");
  return result;
}

/** Server calls only. The shared store schedules daily metadata and price refreshes. */
export function qldFeed(token: string, request: typeof fetch = fetch): Feed {
  if (typeof window !== "undefined") throw new Error("Queensland fuel access requires a server.");
  const secret = token.trim();
  if (!/^[!-~]+$/.test(secret)) throw new Error("Check the Queensland fuel subscriber token.");

  async function get(path: string, key: string) {
    let response: Response;
    try {
      response = await request(HOST + path, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `FPDAPI SubscriberToken=${secret}`,
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch {
      // Neither transport errors nor upstream response bodies are safe to log.
      throw new Error("Queensland fuel feed request failed or timed out.");
    }
    if (response.status !== 200) {
      const hint = [401, 403].includes(response.status) ? " Check the subscriber token." : "";
      throw new Error(`Queensland fuel feed returned HTTP ${response.status}.${hint}`);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      invalid(key);
    }
    return rows(payload, key);
  }

  return {
    async catalogue() {
      const [brands, regions, fuels, sites] = await Promise.all([
        get("/Subscriber/GetCountryBrands" + COUNTRY, "Brands"),
        get("/Subscriber/GetCountryGeographicRegions" + COUNTRY, "GeographicRegions"),
        get("/Subscriber/GetCountryFuelTypes" + COUNTRY, "Fuels"),
        get("/Subscriber/GetFullSiteDetails" + QUEENSLAND, "S"),
      ]);
      return catalogue(brands, regions, fuels, sites);
    },
    async prices(catalogue) {
      return quotes(await get("/Price/GetSitesPrices" + QUEENSLAND, "SitePrices"), catalogue);
    },
  };
}
