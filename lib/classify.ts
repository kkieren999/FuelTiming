import type { Grade, Market } from "./types";

export type AlertKind = "Fill up" | "Watch";
export type Classification = { kind: AlertKind; reason: string };

// All prices are integer tenths of a cent. Quartiles can fall between two prices.
const JUMP = 100;

function percentile(sorted: number[], fraction: number) {
  if (!sorted.length) return NaN;
  const position = fraction * (sorted.length - 1);
  const lower = Math.floor(position);
  return sorted[lower] + (position - lower) * (sorted[Math.ceil(position)] - sorted[lower]);
}

/** Label a scheduled signal without affecting when the next alert can fire. */
export function makeClassifier(
  data: Market,
  grade: Grade,
): (id: string, day: number, role: string) => Classification {
  const { stations } = data;
  const indices = new Map(stations.map((s, i) => [s.id, i]));
  const prices = stations.map((s) => s.prices[grade]);
  const close = (i: number, d: number) => {
    const value = prices[i][d];
    return value == null ? NaN : Math.round(value * 10);
  };

  // Rank once by approximate distance at Brisbane's latitude. Choose the ten
  // nearest reporting sites separately on each date, excluding the target.
  const scale = Math.cos(-0.48);
  const order = stations.map((site, i) => {
    const distance = stations.map(
      (s) => (s.lat - site.lat) ** 2 + ((s.lng - site.lng) * scale) ** 2,
    );
    return distance
      .map((_, j) => j)
      .filter((j) => j !== i)
      .sort((a, b) => distance[a] - distance[b]);
  });

  function snapshot(day: number) {
    const current = stations.map((_, i) => close(i, day));
    const sorted = current.filter(Number.isFinite).sort((a, b) => a - b);
    const rising = new Set<number>();
    const falling = new Set<number>();
    let comparable = 0,
      alreadyUp = 0,
      reversed = 0,
      increases = 0;
    current.forEach((price, i) => {
      if (!Number.isFinite(price)) return;
      const yesterday = close(i, day - 1);
      if (price < yesterday) falling.add(i);
      if (price > yesterday) increases++;

      // The 14-day low and short high allow gaps. Only the short rise
      // requires all four closes, including the decision close.
      let low = price,
        high = price,
        shortLow = price,
        count = 1;
      for (let lag = 1; lag < 14 && lag <= day; lag++) {
        const past = close(i, day - lag);
        if (!Number.isFinite(past)) continue;
        low = Math.min(low, past);
        if (lag <= 3) {
          count++;
          high = Math.max(high, past);
          shortLow = Math.min(shortLow, past);
        }
      }
      if (price - low >= JUMP) alreadyUp++;
      if (high - price >= JUMP) reversed++;
      if (count === 4) {
        comparable++;
        if (price - shortLow >= JUMP) rising.add(i);
      }
    });
    return {
      current,
      rising,
      falling,
      increases,
      median: percentile(sorted, 0.5),
      q25: percentile(sorted, 0.25),
      highest: sorted[sorted.length - 1],
      breadth: rising.size / comparable,
      up14: alreadyUp / sorted.length,
      reverted: reversed / sorted.length,
    };
  }

  const days = new Map<number, ReturnType<typeof snapshot>>();
  function at(day: number) {
    if (!days.has(day)) days.set(day, snapshot(day));
    return days.get(day)!;
  }

  function consistentlyCheap(i: number, day: number) {
    if (day < 20) return false;
    // A 21-day median at or below -6¢ requires at least 11 such days.
    let below = 0;
    for (let d = day - 20; d <= day; d++) {
      const { current, q25 } = at(d);
      if (!Number.isFinite(current[i])) return false;
      if (current[i] <= q25 - 60) below++;
    }
    return below >= 11;
  }

  return (id, day, role) => {
    const i = indices.get(id);
    if (i == null || !Number.isInteger(day) || !Number.isFinite(close(i, day))) {
      return { kind: "Watch", reason: "No closing price is available for this station." };
    }
    const today = at(day);
    const price = today.current[i];
    const flatOrDown = price <= close(i, day - 7);
    const nearby: number[] = [];
    for (const j of order[i]) {
      if (Number.isFinite(today.current[j])) nearby.push(j);
      if (nearby.length === 10) break;
    }
    const exhausted = today.up14 >= 0.5 && 3 * today.reverted >= today.breadth;
    const cooling =
      role === "Unclassified" &&
      day >= 7 &&
      today.median <= at(day - 7).median - 30 &&
      today.falling.size > today.increases &&
      today.breadth < 0.1 &&
      nearby.filter((j) => today.falling.has(j)).length >= 2;

    let reason = "";
    if (exhausted) {
      reason = "Some Brisbane stations are cutting prices after a widespread rise.";
    } else if (cooling) {
      reason = "Nearby prices are falling and Brisbane’s median is down this week.";
    } else if (flatOrDown && today.highest < price + JUMP) {
      reason = "No Brisbane station we track is 10¢/L dearer for this fuel.";
    } else if (flatOrDown && consistentlyCheap(i, day)) {
      reason = "This station has stayed well below typical Brisbane prices.";
    }
    if (!reason) return { kind: "Fill up", reason: "" };

    // A strong local rise takes precedence over a market-wide caution.
    if (nearby.filter((j) => today.rising.has(j)).length >= 3) {
      const local = nearby.map((j) => today.current[j]).sort((a, b) => a - b);
      if (percentile(local, 0.5) >= price + JUMP) {
        return {
          kind: "Fill up",
          reason: "Nearby prices are rising and their median is at least 10¢/L higher.",
        };
      }
    }
    return { kind: "Watch", reason };
  };
}
