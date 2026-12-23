import type { Station } from "./types";
import type { Fuel } from "./fuels";

/** A single unused lock for a hypothetical fill on the selected Brisbane date. */
export type FuelLock = { price: number; grade: Fuel; start: string };
export type Quote = {
  price: number;
  discount: number;
  offer: string | null;
  isLock: boolean;
};

export const lockTerms = "https://www.7eleven.com.au/my-7-eleven/my-7-eleven-faqs.html";

// See OFFERS.md for fuel eligibility and assumptions.
export const offers = [
  {
    id: "freedom",
    name: "Friends of Freedom",
    description: "Show your member card at Freedom Fuels.",
    rate: "8¢/L",
    url: "https://www.freedomfuels.com.au/friends-of-freedom/",
  },
  {
    id: "linkt",
    name: "Linkt Rewards",
    description: "Scan the Linkt app barcode at 7-Eleven.",
    rate: "6¢/L",
    url: "https://www.linkt.com.au/legal/rewards/7-eleven/brisbane",
  },
  {
    id: "budget",
    name: "Budget Direct",
    description: "Scan an eligible Fuel Rewards barcode at 7-Eleven.",
    rate: "6¢/L",
    url: "https://www.budgetdirect.com.au/existing-customers/fuel-rewards.html",
  },
  {
    id: "racq",
    name: "RACQ",
    description: "Show your card at Caltex or Pacific Fuel Solutions.",
    rate: "4¢/L",
    url: "https://www.racq.com.au/car/queensland-fuel-prices",
  },
  {
    id: "woolworths",
    name: "Everyday Rewards",
    description: "Use a valid Woolworths fuel voucher at EG Ampol or Ampol Foodary.",
    rate: "4¢/L",
    url: "https://www.ampol.com.au/convenience/everyday-rewards",
  },
  {
    id: "origin",
    name: "Origin Energy",
    description: "Save 4¢ at EG Ampol or 6¢ total with a Woolworths voucher.",
    rate: "4–6¢/L",
    url: "https://www.originenergy.com.au/terms-and-conditions/origin-fuel-offer-terms-and-conditions/",
  },
  {
    id: "coles",
    name: "Coles fuel docket",
    description: "Use the fuel discount option at Shell Reddy Express.",
    rate: "4¢/L",
    url: "https://www.reddyexpress.com.au/fuels/digital-fuel-docket",
  },
];

function calendarDay(iso: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return NaN;
  const time = Date.parse(iso);
  // Date.parse can silently normalise 31 February to a valid day in March.
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(iso)
    ? time / 86_400_000
    : NaN;
}

export function supportsLock(grade: Fuel) {
  return grade !== "Opal" && grade !== "E85" && grade !== "LPG";
}

export function freedomRate(grade: Fuel) {
  if (grade === "Opal" || grade === "E85" || grade === "LPG") return 0;
  return grade === "P95" || grade === "P98" ? 10 : 8;
}

export function isLockActive(lock: FuelLock | null, grade: Fuel, date: string): boolean {
  if (!supportsLock(grade)) return false;
  if (!lock || lock.grade !== grade || !Number.isFinite(lock.price) || lock.price <= 0)
    return false;
  const age = calendarDay(date) - calendarDay(lock.start);
  return age >= 0 && age < 7;
}

function normalise(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function isSevenEleven(station: Pick<Station, "brand" | "name">): boolean {
  return (
    /^7 ?eleven$/.test(normalise(station.brand)) || /^7 ?eleven\b/.test(normalise(station.name))
  );
}

/**
 * Compare alternative redemptions for one fill. No state is consumed by previewing
 * a quote. Prices and discounts are in cents/L, computed in tenths to match QLD.
 */
export function quote(
  station: Pick<Station, "brand" | "name">,
  grade: Fuel,
  pump: number,
  litres: number,
  date: string,
  enabled: string[],
  lock: FuelLock | null,
): Quote {
  const full = Math.round(pump * 10);
  const base = { price: pump, discount: 0, offer: null, isLock: false };
  if (!Number.isFinite(pump) || pump <= 0 || !(litres >= 5 && litres <= 100)) return base;

  const apply = (tenths: number, offer: string, isLock = false): Quote => {
    if (tenths <= 0 || tenths > full) return base;
    return { price: (full - tenths) / 10, discount: tenths / 10, offer, isLock };
  };
  const has = (id: string) => enabled.includes(id);
  if (grade === "Opal" || grade === "E85") return base;
  if (grade === "LPG") {
    const caltex = [station.brand, station.name].some((value) =>
      /^caltex\b/.test(normalise(value)),
    );
    return caltex && has("racq") ? apply(40, "RACQ") : base;
  }
  if (isSevenEleven(station)) {
    const alternate = has("linkt") ? "Linkt Rewards" : has("budget") ? "Budget Direct" : null;
    const saving =
      lock && isLockActive(lock, grade, date)
        ? Math.min(250, full - Math.round(lock.price * 10))
        : 0;
    // A tie favours the recurring offer so the lock remains available for later.
    if (alternate && saving <= 60) return apply(60, alternate);
    return apply(saving, "7-Eleven Fuel Lock", true);
  }

  const brand = normalise(station.brand);
  const name = normalise(station.name);
  const matches = (pattern: RegExp) => pattern.test(brand) || pattern.test(name);
  if (has("freedom") && matches(/^freedom fuels?\b/))
    return apply(freedomRate(grade) * 10, "Friends of Freedom");
  if (has("racq") && matches(/^(caltex|pacific fuel solutions)\b/)) return apply(40, "RACQ");
  if (has("coles") && matches(/^(shell )?(reddy|coles) express\b/))
    return apply(40, "Coles fuel docket");
  const eg = matches(/^eg ampol\b/);
  if (eg && has("origin")) {
    return has("woolworths") ? apply(60, "Origin + Woolworths") : apply(40, "Origin Energy");
  }
  if (has("woolworths") && (eg || matches(/^ampol foodary\b/))) {
    return apply(40, "Everyday Rewards");
  }
  return base;
}
