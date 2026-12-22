import type { Grade } from "../lib/types";

export type Source = "demo" | "qld";
export type Site = {
  id: string;
  name: string;
  address: string;
  suburb: string;
  postcode: string;
  brand: string;
  lat: number;
  lng: number;
};
export type Catalogue = { sites: Site[]; fuels: Record<string, Grade> };
// Timestamps are UTC milliseconds. A reported stock-out has a null price.
export type Quote = {
  siteId: string;
  grade: Grade;
  tenths: number | null;
  reportedAt: number;
};
export type Feed = {
  catalogue(): Promise<Catalogue>;
  prices(catalogue: Catalogue, day?: number): Promise<Quote[]>;
  simulation?: { firstDay: number; fast: boolean };
};
export type Snapshot = {
  simDay?: number;
  catalogueAt: number;
  checkedAt: number;
  sites: Site[];
  quotes: Quote[];
};
