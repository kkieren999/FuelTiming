import { strict as assert } from "node:assert";
import { test } from "node:test";
import { qldFeed } from "../server/qld";

const token = "offline-test-token";
const site = {
  S: 61400001,
  N: "Test station",
  A: "10 Example St",
  P: "4122",
  B: 20,
  G1: 9,
  G2: 9,
  G3: 1,
  Lat: -27.55,
  Lng: 153.09,
};
const price = {
  SiteId: "61400001",
  FuelId: 12,
  Price: 1679,
  TransactionDateUtc: "2025-01-30T14:00:00",
  CollectionMethod: "Q",
};
const fixtures: Record<string, unknown> = {
  GetCountryBrands: { Brands: [{ BrandId: "20", Name: "Example" }] },
  GetCountryGeographicRegions: {
    GeographicRegions: [
      { GeoRegionId: 9, GeoRegionLevel: 1, Name: "Mansfield" },
      { GeoRegionId: 9, GeoRegionLevel: 2, Name: "Brisbane" },
      { GeoRegionId: 1, GeoRegionLevel: 3, Name: "Queensland" },
    ],
  },
  GetCountryFuelTypes: {
    Fuels: [
      { FuelId: 2, Name: "Unleaded" },
      { FuelId: "12", Name: "e10" },
      { FuelId: 5, Name: "Premium Unleaded 95" },
      { FuelId: 999, Name: "e10/Unleaded" },
    ],
  },
  GetFullSiteDetails: {
    S: [
      { ...site, OtherField: "ignored" },
      { ...site, S: "61400002", G1: 15, P: 4870, Lat: "-16.92", Lng: "145.77" },
      { ...site, S: 61400003, G3: 2 },
      { ...site, S: 61400004, Lat: null },
    ],
  },
  GetSitesPrices: {
    SitePrices: [
      price,
      {
        ...price,
        SiteId: 61400002,
        FuelId: "2",
        Price: "9999",
        TransactionDateUtc: "2025-01-30T14:10:01.2340000Z",
      },
      { ...price, SiteId: 61400003 },
      { ...price, FuelId: 5 },
      { ...price, FuelId: 999 },
    ],
  },
};

function offline(overrides: Record<string, unknown> = {}) {
  const responses = { ...fixtures, ...overrides };
  const calls: { url: URL; init?: RequestInit }[] = [];
  const feed = qldFeed(token, async (input, init) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    return Response.json(responses[url.pathname.split("/").pop()!]);
  });
  return { feed, calls };
}

test("statewide v1.7 requests send credentials only to the production host", async () => {
  const { feed, calls } = offline();
  const catalogue = await feed.catalogue();
  await feed.prices(catalogue);
  const country = "?countryId=21";
  const qld = country + "&geoRegionLevel=3&geoRegionId=1";
  assert.deepEqual(
    calls.map(({ url }) => url.pathname + url.search).sort(),
    [
      "/Subscriber/GetCountryBrands" + country,
      "/Subscriber/GetCountryGeographicRegions" + country,
      "/Subscriber/GetCountryFuelTypes" + country,
      "/Subscriber/GetFullSiteDetails" + qld,
      "/Price/GetSitesPrices" + qld,
    ].sort(),
  );
  for (const { url, init } of calls) {
    assert.equal(url.origin, "https://fppdirectapi-prod.fuelpricesqld.com.au");
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    assert.ok(init?.signal instanceof AbortSignal);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Authorization"), "FPDAPI SubscriberToken=" + token);
    assert.equal(headers.get("Accept"), "application/json");
  }
});

test("compact QLD sites join level-one regions, brands and fuel IDs without a Brisbane filter", async () => {
  const { feed } = offline();
  const data = await feed.catalogue();
  assert.deepEqual(data.fuels, { 2: "U91", 5: "P95", 12: "E10" });
  assert.equal(data.sites.length, 2);
  assert.deepEqual(data.sites[0], {
    id: "61400001",
    name: "Test station",
    brand: "Example",
    address: "10 Example St",
    suburb: "Mansfield",
    postcode: "4122",
    lat: -27.55,
    lng: 153.09,
  });
  assert.equal(data.sites[1].postcode, "4870");
  assert.equal(data.sites[1].lat, -16.92);
  assert.equal(data.sites[1].suburb, "");
  assert.deepEqual(await feed.prices(data), [
    { siteId: "61400001", grade: "E10", tenths: 1679, reportedAt: Date.UTC(2025, 0, 30, 14) },
    {
      siteId: "61400002",
      grade: "U91",
      tenths: null,
      reportedAt: Date.UTC(2025, 0, 30, 14, 10, 1, 234),
    },
    { siteId: "61400001", grade: "P95", tenths: 1679, reportedAt: Date.UTC(2025, 0, 30, 14) },
  ]);
});

test("catalogue names keep all nine Queensland fuels distinct and ignore ambiguous blends", async () => {
  const names = [
    "e10",
    "Unleaded",
    "PULP 95/96 RON",
    "PULP 98 RON",
    "Diesel",
    "Premium Diesel",
    "LPG",
    "e85",
    "OPAL",
    "Premium Unleaded",
    "e10/Unleaded",
  ];
  const { feed } = offline({
    GetCountryFuelTypes: names.map((Name, i) => ({ Name, FuelId: 40 + i })),
    GetSitesPrices: names.map((_, i) => ({ ...price, FuelId: 40 + i, Price: 1300 + i })),
  });
  const batch = await feed.prices(await feed.catalogue());
  assert.deepEqual(
    batch.map((q) => q.grade),
    ["E10", "U91", "P95", "P98", "Diesel", "PremiumDiesel", "LPG", "E85", "Opal"],
  );
  assert.ok(batch.every((q, i) => q.tenths === 1300 + i));
});

test("bare lists use supplied fuel IDs and skip individual invalid prices, IDs and timestamps", async () => {
  const row = { ...price, FuelId: 42 };
  const { feed } = offline({
    GetCountryFuelTypes: [{ FuelId: 42, Name: " Unleaded 91 " }],
    GetSitesPrices: [
      ...[null, "", -1, 0, 499, 5001, 1600.1, "1700x", true].map((Price) => ({ ...row, Price })),
      ...["2025-02-30T00:00:00", "2025-06-01", "2999-01-01T00:00:00Z", null, 123].map(
        (TransactionDateUtc) => ({ ...row, TransactionDateUtc }),
      ),
      { ...row, SiteId: "__proto__" },
      { ...row, FuelId: "constructor" },
      { ...row, Price: 500 },
      { ...row, Price: "5000", TransactionDateUtc: "2025-02-01T00:00:00+10:00" },
    ],
  });
  assert.deepEqual(await feed.prices(await feed.catalogue()), [
    { siteId: "61400001", grade: "U91", tenths: 500, reportedAt: Date.UTC(2025, 0, 30, 14) },
    { siteId: "61400001", grade: "U91", tenths: 5000, reportedAt: Date.UTC(2025, 0, 31, 14) },
  ]);
});

test("unusable responses reject the refresh instead of publishing empty data", async () => {
  for (const overrides of [
    { GetCountryBrands: { Brands: [] } },
    { GetCountryGeographicRegions: { GeographicRegions: [null, {}] } },
    { GetCountryFuelTypes: { Fuels: [{ FuelId: 5, Name: "Premium Unleaded" }] } },
    { GetFullSiteDetails: { S: [{ ...site, Lng: 181 }] } },
  ]) {
    await assert.rejects(offline(overrides).feed.catalogue(), /no usable/);
  }
  const data = await offline().feed.catalogue();
  for (const payload of [null, { Error: token }, { SitePrices: [] }, [{ ...price, SiteId: 1 }]]) {
    await assert.rejects(
      offline({ GetSitesPrices: payload }).feed.prices(data),
      /no usable SitePrices/,
    );
  }
});

test("errors exclude transport details, credentials and upstream bodies", async () => {
  assert.throws(() => qldFeed("  "), /subscriber token/);
  assert.throws(() => qldFeed("bad\ntoken"), /subscriber token/);
  const data = await offline().feed.catalogue();
  const errors: [typeof fetch, RegExp][] = [
    [
      async () => new Response(token, { status: 401, statusText: token }),
      /HTTP 401.*subscriber token/,
    ],
    [async () => new Response(token, { status: 503 }), /HTTP 503/],
    [async () => new Response(token), /no usable SitePrices/],
    [
      async () => {
        throw new Error(token);
      },
      /failed or timed out/,
    ],
  ];
  for (const [request, expected] of errors) {
    await assert.rejects(qldFeed(token, request).prices(data), (error: Error) => {
      assert.match(error.message, expected);
      assert.ok(!String(error.stack).includes(token));
      assert.equal(error.cause, undefined);
      return true;
    });
  }
});
