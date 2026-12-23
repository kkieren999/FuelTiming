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
const priceLimit = 5;
const previewLimit = 3;
// Four map controls in the top right. Keep logo labels clear of them.
const controlsBottom = 206;
const w = 45,
  h = 18; // Half the CSS size of a logo and price label.

/** Put a visible selection first without reordering the map or changing price ranks. */
export function previewPins(pins: StationPin[], pinnedId?: string): StationPin[] {
  const preview = pins.slice(0, previewLimit);
  if (!pinnedId) return preview;
  const selected = pins.find((pin) => pin.site.id === pinnedId);
  if (!selected) return preview;
  return [selected, ...preview.filter((pin) => pin !== selected)].slice(0, previewLimit);
}

/** Keep rankings and the full set of stations independent of map detail.
 * Statewide views can place hundreds of dots on the same few pixels. Render
 * the cheapest representative in each small cell until the user zooms in.
 */
export function displayPins(pins: StationPin[]) {
  if (pins.length <= 100) return pins;
  const occupied = new Set<string>();
  return pins.filter(({ x, y, dot }, i) => {
    if (!dot || i < previewLimit) return true;
    const cell = Math.floor(x / 12) + ":" + Math.floor(y / 12);
    if (occupied.has(cell)) return false;
    occupied.add(cell);
    return true;
  });
}

// Try the natural position first, then the closest free obstacle edge.
function labelPosition(pin: StationPin, blocked: Box[], width: number, height: number) {
  const { x, y } = pin;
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

  const xs = [x, minX, maxX, x - w - 7, x + w + 7];
  const ys = [above, y + h + 7, y, minY, maxY];
  for (const b of blocked) {
    xs.push(b.x1 - w - gap, b.x2 + w + gap);
    ys.push(b.y1 - h - gap, b.y2 + h + gap);
  }
  let best: { left: number; top: number } | null = null;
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

// On small maps early labels can split the space into unusable slivers.
// At 254×160 two columns of three labels still fit to the left of the
// controls, above the attribution strip, including the optional selected dot.
function reflow(labels: StationPin[], width: number, height: number) {
  const slots: { left: number; top: number }[] = [];
  for (let top = height - 34 - h; top >= 4 + h; top -= 2 * h + gap) {
    for (let left = 4 + w; left <= width - 4 - w; left += 2 * w + gap) {
      if (left + w + gap <= width - 56 || top - h >= controlsBottom + gap) slots.push({ left, top });
    }
  }
  for (const pin of labels) {
    if (!slots.length) {
      pin.dot = true;
      pin.left = pin.x;
      pin.top = pin.y;
      continue;
    }
    const distance = (slot: (typeof slots)[number]) =>
      (slot.left - pin.x) ** 2 + (slot.top - pin.y) ** 2;
    const nearest = slots.reduce((a, b) => (distance(a) <= distance(b) ? a : b));
    slots.splice(slots.indexOf(nearest), 1);
    pin.left = nearest.left;
    pin.top = nearest.top;
  }
}

/** Input is in Wallet price order, including the stationCards tie breakers.
 * x/y are actual projected coordinates, left/top are label centres in CSS pixels.
 */
export function layoutStations(
  sites: StationCardData[],
  project: (site: StationCardData) => Point,
  width: number,
  height: number,
  selectedId?: string,
) {
  const leaders: StationCardData[] = [];
  const pins: StationPin[] = [];
  if (!(width > 0 && height > 0 && Number.isFinite(width + height))) return { leaders, pins };
  const labels: StationPin[] = [];
  let selectedDot: StationPin | undefined;
  for (const site of sites) {
    const { x, y } = project(site);
    if (!(x >= 0 && y >= 0 && x <= width && y <= height)) continue;
    const dot = labels.length >= priceLimit || !Number.isFinite(site.deal?.price);
    const rank = !dot && leaders.length < 3 ? leaders.length + 1 : null;
    if (rank) leaders.push(site);
    const pin: StationPin = { site, x, y, left: x, top: y, rank, dot };
    pins.push(pin);
    if (!dot) labels.push(pin);
    else if (site.id === selectedId) selectedDot = pin;
  }
  // Only promote a visible dot. Selecting an existing label leaves the layout
  // unchanged, and an unavailable selection never consumes a priced slot.
  if (selectedDot) {
    selectedDot.dot = false;
    labels.push(selectedDot);
  }

  const blocked: Box[] = [{ x1: width - 56, x2: width, y1: 0, y2: controlsBottom }];
  for (const pin of labels) {
    const box = labelPosition(pin, blocked, width, height);
    if (!box) {
      reflow(labels, width, height);
      break;
    }
    pin.left = box.left;
    pin.top = box.top;
    blocked.push({ x1: pin.left - w, x2: pin.left + w, y1: pin.top - h, y2: pin.top + h });
  }
  return { leaders, pins };
}
