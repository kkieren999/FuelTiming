import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { Market } from "../lib/types";
import { cyclePrice, DEMO_DAY } from "./cycle";
import type { Feed } from "./feed";
import { qldFeed } from "./qld";

// Exercise the actual HTTP decoder with an in-memory transport. Locations come
// from our open archive. None of the synthetic prices represent current reports.
export function demoFeed(clock = Date.now, fast = false): Feed {
  const { stations }: Market = JSON.parse(
    gunzipSync(readFileSync("data/brisbane.json.gz")).toString("utf8"),
  );
  const brands = [...new Set(stations.map((s) => s.brand))];
  const suburbs = [...new Set(stations.map((s) => s.suburb))];
  const endpoints = {
    GetCountryBrands: () => ({
      Brands: brands.map((Name, i) => ({ BrandId: i + 1, Name })),
    }),
    GetCountryGeographicRegions: () => ({
      GeographicRegions: suburbs.map((Name, i) => ({
        Name,
        GeoRegionLevel: 1,
        GeoRegionId: i + 1,
      })),
    }),
    GetCountryFuelTypes: () => ({
      Fuels: [
        { FuelId: 2, Name: "Unleaded" },
        { FuelId: 12, Name: "e10" },
      ],
    }),
    GetFullSiteDetails: () => ({
      S: stations.map((s) => ({
        S: Number(s.id),
        N: s.name,
        B: brands.indexOf(s.brand) + 1,
        A: s.address,
        P: s.postcode,
        G1: suburbs.indexOf(s.suburb) + 1,
        G3: 1,
        Lat: s.lat,
        Lng: s.lng,
      })),
    }),
    GetSitesPrices: (day: number) => {
      const timestamp = new Date(clock()).toISOString().slice(0, 19);
      return {
        SitePrices: stations.flatMap((site) =>
          (["E10", "U91"] as const).flatMap((grade) => {
            if (!site.prices[grade].some((value) => value !== null)) return [];
            return [
              {
                SiteId: Number(site.id),
                FuelId: grade === "E10" ? 12 : 2,
                Price: cyclePrice(site.id, grade, day) ?? 9999,
                TransactionDateUtc: timestamp,
                CollectionMethod: "Q",
              },
            ];
          }),
        ),
      };
    },
  };
  const transport = (day: number) =>
    qldFeed("offline-demo", async (input) => {
      const path = new URL(String(input)).pathname.split("/").pop() as keyof typeof endpoints;
      return Response.json(endpoints[path](day));
    });
  return {
    simulation: { firstDay: DEMO_DAY, fast },
    catalogue: transport(DEMO_DAY).catalogue,
    prices: (catalogue, day = DEMO_DAY) => transport(day).prices(catalogue),
  };
}
