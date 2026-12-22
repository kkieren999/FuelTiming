export type Grade = "E10" | "U91";

export type Station = {
  id: string;
  name: string;
  brand: string;
  address: string;
  suburb: string;
  postcode: string;
  lat: number;
  lng: number;
  /** Last pump price of each Brisbane calendar day, in cents per litre. */
  prices: Record<Grade, (number | null)[]>;
};

export type Market = { start: string; end: string; stations: Station[] };
