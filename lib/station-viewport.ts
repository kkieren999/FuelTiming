import type { StationCardData } from "./station-cards";

type Point = { x: number; y: number };
export type StationPin = Point & {
  site: StationCardData;
  left: number;
  top: number;
  rank: number | null;
  dot: boolean;
};

type Box = { x1: number; x2: number; y1: number; y2: number };
const gap = 6;

// Keep the first three labels readable even for co-located stations. For a
// congested pin, the nearest free spot lies along a screen or obstacle edge.
function labelPosition(
  pin: StationPin,
  blocked: Box[],
  width: number,
  height: number,
  w: number,
  h: number,
) {
  const { x, y, rank } = pin;
  const minX = w + 4,
    maxX = width - w - 4;
  const minY = h + 4,
    maxY = height - h - 34; // attribution strip
  const fits = (left: number, top: number) =>
    left >= minX &&
    left <= maxX &&
    top >= minY &&
    top <= maxY &&
    blocked.every(
      (b) =>
        left <= b.x1 - w - gap ||
        left >= b.x2 + w + gap ||
        top <= b.y1 - h - gap ||
        top >= b.y2 + h + gap,
    );
  const above = y - h - 7;
  if (fits(x, above)) return { left: x, top: above };
  if (!rank) return null;

  const xs = [x, minX, maxX, x - w - 7, x + w + 7];
  const ys = [above, y + h + 7, y, minY, maxY];
  for (const b of blocked) {
    xs.push(b.x1 - w - gap, b.x2 + w + gap);
    ys.push(b.y1 - h - gap, b.y2 + h + gap);
  }
  let best = {
    left: Math.max(minX, Math.min(maxX, x)),
    top: Math.max(minY, Math.min(maxY, above)),
  };
  let score = Infinity;
  for (const left of xs) {
    for (const top of ys) {
      if (!fits(left, top)) continue;
      const dx = Math.abs(x - left),
        dy = Math.abs(y - top);
      // Prefer a short connector that leaves the station anchor visible.
      const covers = dx < w + 3 && dy < h + 3;
      const cost = dx * dx + dy * dy + (covers ? width * width + height * height : 0);
      if (cost < score) {
        best = { left, top };
        score = cost;
      }
    }
  }
  return best;
}

/** Input is in Wallet price order, including the stationCards tie breakers.
 * x/y are actual projected coordinates, left/top are label centres in CSS pixels.
 */
export function layoutStations(
  sites: StationCardData[],
  project: (site: StationCardData) => Point,
  width: number,
  height: number,
) {
  const leaders: StationCardData[] = [];
  const pins: StationPin[] = [];
  if (!(width > 0 && height > 0)) return { leaders, pins };
  const blocked: Box[] = [{ x1: width - 56, x2: width, y1: 0, y2: 156 }];
  for (const site of sites) {
    const { x, y } = project(site);
    if (!(x >= 0 && y >= 0 && x <= width && y <= height)) continue;
    const priced = Number.isFinite(site.deal?.price);
    const rank = priced && leaders.length < 3 ? leaders.length + 1 : null;
    if (rank) leaders.push(site);
    const pin: StationPin = { site, x, y, left: x, top: y, rank, dot: true };
    const w = rank ? 45 : 35,
      h = rank ? 17 : 16; // Half the CSS label dimensions
    const box = priced && labelPosition(pin, blocked, width, height, w, h);
    if (box) {
      pin.left = box.left;
      pin.top = box.top;
      pin.dot = false;
      blocked.push({ x1: pin.left - w, x2: pin.left + w, y1: pin.top - h, y2: pin.top + h });
    }
    pins.push(pin);
  }
  return { leaders, pins };
}
