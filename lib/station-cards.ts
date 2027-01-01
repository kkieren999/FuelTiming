import { publicLive, uiPath, pricesPath } from "./public-deployment";
import type { MapSite } from "./board";
import { fillQuote, type Preferences } from "./demo-preferences";
import { distance } from "./replay";
import { stationSearch } from "./station-search";

export type StationCardData = MapSite & {
  deal: ReturnType<typeof fillQuote>;
  fromPrimary: number | null;
};

// The API's km follows the station being inspected. Anchor cards to the
// dashboard station so tapping a row never reorders ties or changes distances.
export function stationCards(
  sites: MapSite[],
  prefs: Preferences,
  date: string,
  search = "",
): StationCardData[] {
  const primary = sites.find((s) => s.id === prefs.primary);
  const matches = stationSearch(search);
  return sites
    .filter(matches)
    .map((site) => ({
      ...site,
      deal: fillQuote(site, prefs, date),
      fromPrimary: primary ? distance(primary, site) : null,
    }))
    .sort(
      (a, b) =>
        (a.deal?.price ?? Infinity) - (b.deal?.price ?? Infinity) ||
        (a.fromPrimary ?? Infinity) - (b.fromPrimary ?? Infinity) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}

export function cardPrice(site: StationCardData) {
  if (site.deal) return site.deal.price.toFixed(1) + "¢";
  return site.reportedAt === null ? "No report" : "Out of stock";
}

const shortNames = new Map([
  ["Friends of Freedom", "Freedom"],
  ["Linkt Rewards", "Linkt"],
  ["7-Eleven Fuel Lock", "Fuel Lock"],
  ["Everyday Rewards", "Everyday"],
  ["Origin + Woolworths", "Origin + Woolies"],
  ["Origin Energy", "Origin"],
  ["Coles fuel docket", "Coles"],
]);

export function offerName(offer: string) {
  return shortNames.get(offer) ?? offer;
}

const brands = new Map([
  ["7 Eleven", "seven.svg"],
  ["Ampol", "ampol.svg"],
  ["BP", "bp.svg"],
  ["Caltex", "caltex.png"],
  ["EG Ampol", "eg.svg"],
  ["Enhance", "enhance.png"],
  ["Freedom Fuels", "freedom.png"],
  ["Liberty", "liberty.png"],
  ["Metro Fuel", "metro.png"],
  ["Pacific Fuel Solutio", "pacific.png"],
  ["Pacific Fuel Solutions", "pacific.png"],
  ["Pearl Energy", "pearl.png"],
  ["Reddy Express", "reddy.png"],
  ["Shell", "shell.svg"],
  ["SOLO", "solo.png"],
  ["U-Go", "ugo.svg"],
  ["United", "united.png"],
]);

export function brandLogo(site: Pick<MapSite, "brand" | "name">) {
  let brand = site.brand;
  if (brand === "Unknown") {
    if (/^EG Ampol\b/i.test(site.name)) brand = "EG Ampol";
    else if (/^Ampol Foodary\b/i.test(site.name)) brand = "Ampol";
  }
  const filename = brands.get(brand);
  return filename ? uiPath("/brands/" + filename) : null;
}

// Use a text fallback for independent stations without a verified brand mark.
export function stationInitials(site: Pick<MapSite, "name"> & { suburb?: string }) {
  const name = site.name.trim();
  const suffix = " " + (site.suburb ?? "").trim();
  const business = name.toLowerCase().endsWith(suffix.toLowerCase())
    ? name.slice(0, -suffix.length)
    : name;
  return business
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}

// Keep the exact trading name for unusual sites and show the full address on expansion.
export function stationTitle(site: Pick<MapSite, "brand" | "name" | "suburb">) {
  const prefix = site.name.match(
    /^(7-Eleven|Ampol Foodary|Shell Reddy Express|EG Ampol|Freedom Fuels|Pacific Fuel Solutions|Metro Petroleum|Pearl Energy|BP|Caltex|Liberty|United|U-Go|Solo|Shell|Ampol)\s+(.+)$/i,
  );
  if (prefix) return { name: prefix[1], location: prefix[2] };
  return { name: site.name, location: site.suburb };
}
