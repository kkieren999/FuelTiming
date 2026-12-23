import { fuels, type Fuel } from "../lib/fuels";
import { loadCatalogue } from "./catalogue";
import { cyclePrice, DEMO_DAY } from "./cycle";
import type { Feed } from "./feed";
import { qldFeed } from "./qld";

// These IDs are local fixtures. The live decoder resolves IDs by catalogue name.
const products: Record<Fuel, [number, string]> = {
  E10: [12, "e10"],
  U91: [2, "Unleaded"],
  P95: [101, "PULP 95/96 RON"],
  P98: [102, "PULP 98 RON"],
  Diesel: [103, "Diesel"],
  PremiumDiesel: [104, "Premium Diesel"],
  LPG: [105, "LPG"],
  E85: [106, "e85"],
  Opal: [107, "OPAL"],
};

// Exercise the actual HTTP decoder with an in-memory transport. Locations come
// from our open archive. None of the synthetic prices represent current reports.
export function demoFeed(clock = Date.now, fast = false): Feed {
  const stations = loadCatalogue();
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
      Fuels: fuels.map((grade) => {
        const [FuelId, Name] = products[grade];
        return { FuelId, Name };
      }),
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
          site.fuels.map((grade) => ({
            SiteId: Number(site.id),
            FuelId: products[grade][0],
            Price: cyclePrice(site.id, grade, day) ?? 9999,
            TransactionDateUtc: timestamp,
            CollectionMethod: "Q",
          })),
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
