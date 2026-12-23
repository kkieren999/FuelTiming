import {
  defaultStation,
  radii,
  type Filters,
  type MapSite,
  type PriceRow,
  type Prices,
} from "../lib/board";
import { isFuel } from "../lib/fuels";
import { distance } from "../lib/replay";
import { stationSearch } from "../lib/station-search";
import type { Snapshot, Source } from "./feed";

const minute = 60_000;
export function parseFilters(params: URLSearchParams): Filters | null {
  const station = params.get("station") ?? defaultStation;
  const grade = params.get("grade") ?? "E10";
  const radius = Number(params.get("radius") ?? "5");
  const sort = params.get("sort") ?? "price";
  const q = (params.get("q") ?? "").trim();
  if (
    !/^\d{1,15}$/.test(station) ||
    !isFuel(grade) ||
    !radii.includes(radius) ||
    (sort !== "price" && sort !== "distance") ||
    q.length > 80
  )
    return null;
  return { station, grade, radius, sort, q };
}

export function project(
  data: Snapshot | null,
  source: Source,
  filter: Filters,
  now: number,
  notice: string,
  dashboard = false,
): Prices {
  if (!data) return { state: "waiting" };
  const { catalogueAt, checkedAt } = data;
  const validForMs = Math.min(checkedAt + 30 * minute, catalogueAt + 1440 * minute) - now;
  if (!Number.isFinite(validForMs) || validForMs <= 0 || checkedAt > now || catalogueAt > now) {
    return { state: "stale", checkedAt };
  }
  if (source === "qld" && !notice.trim()) return { state: "unavailable" };

  const { station, grade, radius, sort, q } = filter;
  const origin = data.sites.find((s) => s.id === station);
  const quotes = new Map(data.quotes.filter((p) => p.grade === grade).map((p) => [p.siteId, p]));
  const matches = stationSearch(q);
  const rows: PriceRow[] = [];
  const sites: MapSite[] | undefined = dashboard && source === "demo" ? [] : undefined;
  const prices: number[] = [];
  let selected: PriceRow | null = null;
  for (const site of data.sites) {
    const quote = quotes.get(site.id);
    const km = origin ? distance(origin, site) : null;
    const local = km !== null && km <= radius;
    if (local && quote?.tenths != null) prices.push(quote.tenths);
    const address = [site.address, site.suburb, site.postcode].filter(Boolean).join(", ");
    // Stock-outs have a report, unlike stations that don't sell this fuel.
    const match = !!quote && (q ? matches(site) : site !== origin && local);
    if (!match && site !== origin && !(sites && quote)) continue;
    const row = {
      id: site.id,
      name: site.name,
      address,
      brand: site.brand,
      km: km === null ? null : Math.round(km * 100) / 100,
      tenths: quote?.tenths ?? null,
      reportedAt: quote?.reportedAt ?? null,
    };
    if (site === origin) selected = row;
    if (match) rows.push(row);
    if (sites && quote) {
      const { lat, lng, suburb, postcode } = site;
      sites.push({ ...row, lat, lng, suburb, postcode });
    }
  }
  rows.sort(
    (a, b) =>
      (sort === "price" ? (a.tenths ?? Infinity) - (b.tenths ?? Infinity) : 0) ||
      (a.km ?? 0) - (b.km ?? 0) ||
      a.name.localeCompare(b.name),
  );
  prices.sort((a, b) => a - b);
  const n = prices.length;
  const area = n
    ? {
        count: n,
        low: prices[0],
        median: (prices[Math.floor((n - 1) / 2)] + prices[Math.floor(n / 2)]) / 2,
        high: prices[n - 1],
      }
    : null;
  return {
    state: "ready",
    source,
    checkedAt,
    validForMs,
    grade,
    selected,
    area,
    matches: rows.length,
    rows: rows.slice(0, 15),
    ...(sites && { sites }),
    notice,
  };
}
