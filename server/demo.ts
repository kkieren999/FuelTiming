import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { Market } from "../lib/types";
import { qldFeed } from "./qld";

// Exercise the actual HTTP decoder with an in-memory transport. Locations come
// from our open archive. None of the synthetic prices represent current reports.
export function demoFeed(clock = Date.now) {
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
    GetSitesPrices: () => {
      const tick = Math.floor(clock() / 300_000);
      return {
        SitePrices: stations.flatMap((site, i) =>
          (["E10", "U91"] as const).flatMap((grade) => {
            if (!site.prices[grade].some((value) => value !== null)) return [];
            // Stagger changes over several polls. The selected example changes
            // every tick so the sync loop can be observed without an API key.
            const period = site.id === "61401545" ? 1 : 3 + (i % 12);
            const step = Math.floor(tick / period);
            const base = site.id === "61401545" ? 1749 : 1699 + ((i * 13) % 29) * 10;
            const amount = base + (step % 4) * 10 + (grade === "U91" ? 30 : 0);
            return [
              {
                SiteId: Number(site.id),
                FuelId: grade === "E10" ? 12 : 2,
                Price: i % 31 === 0 ? 9999 : amount,
                TransactionDateUtc: new Date(step * period * 300_000).toISOString().slice(0, 19),
                CollectionMethod: "Q",
              },
            ];
          }),
        ),
      };
    },
  };
  return qldFeed("offline-demo", async (input) => {
    const path = new URL(String(input)).pathname.split("/").pop() as keyof typeof endpoints;
    return Response.json(endpoints[path]());
  });
}
