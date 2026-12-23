import { readFileSync } from "node:fs";
import type { Fuel } from "../lib/fuels";
import type { Site } from "./feed";

type CatalogueSite = Site & { fuels: Fuel[] };

export function loadCatalogue(): CatalogueSite[] {
  return JSON.parse(readFileSync("data/queensland.json", "utf8"));
}
