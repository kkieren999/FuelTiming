import type { Grade } from "./types";

// Stable values for preferences and URLs. 95 and 96 share one source category.
export const fuels = [
  "E10",
  "U91",
  "P95",
  "P98",
  "Diesel",
  "PremiumDiesel",
  "LPG",
  "E85",
  "Opal",
] as const;
export type Fuel = (typeof fuels)[number];
export const fuelName: Record<Fuel, string> = {
  E10: "E10",
  U91: "Unleaded 91",
  P95: "Premium 95/96",
  P98: "Premium 98",
  Diesel: "Diesel",
  PremiumDiesel: "Premium diesel",
  LPG: "LPG",
  E85: "E85",
  Opal: "Opal",
};

export const fuelShort: Record<Fuel, string> = {
  ...fuelName,
  U91: "U91",
  P95: "95/96",
  P98: "98",
  PremiumDiesel: "Prem. diesel",
};

export function isFuel(value: unknown): value is Fuel {
  return typeof value === "string" && fuels.some((fuel) => fuel === value);
}

// The historical replay and forecast model have a smaller, fixed training set.
export function isModelGrade(value: Fuel): value is Grade {
  return value === "E10" || value === "U91";
}
