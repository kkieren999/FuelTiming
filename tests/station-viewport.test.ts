import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { MapSite } from "../lib/board";
import { initialPreferences } from "../lib/demo-preferences";
import { stationCards } from "../lib/station-cards";
import { layoutStations, type StationPin } from "../lib/station-viewport";

function site(id: string, tenths: number | null = 1720, brand = "Liberty"): MapSite {
  return {
    id,
    name: id,
    brand,
    tenths,
    reportedAt: 123,
    km: 0,
    address: "",
    suburb: "Brisbane",
    postcode: "4000",
    lat: -27.5,
    lng: 153,
  };
}

const rows = stationCards(
  [
    site("A", 1690),
    site("B", 1780, "Freedom Fuels"),
    site("D"),
    site("C"),
    site("E"),
    site("F", null),
  ],
  { ...initialPreferences, enabled: ["freedom"] },
  "2026-12-23",
);

const crowded = stationCards(
  [...rows, site("G", 1730), site("H", 1730), site("I", 1730), site("J", 1750)],
  { ...initialPreferences, enabled: ["freedom"] },
  "2026-12-23",
);

function checkLabels(pins: StationPin[], width: number, height: number) {
  assert.deepEqual(
    pins.map((p) => p.rank),
    [1, 2, 3, null, null, null, null, null, null, null],
  );
  const labels = pins.filter((p) => !p.dot);
  assert.equal(labels.length, 7);
  for (const [index, { left, top, rank }] of labels.entries()) {
    const w = rank ? 45 : 35,
      h = rank ? 17 : 16;
    assert.ok(left >= w && left <= width - w && top >= h && top <= height - 30 - h);
    assert.ok(left + w <= width - 56 || top - h >= 156);
    for (const previous of labels.slice(0, index)) {
      assert.ok(
        Math.abs(left - previous.left) >= w + (previous.rank ? 45 : 35) ||
          Math.abs(top - previous.top) >= h + (previous.rank ? 17 : 16),
      );
    }
  }
}

test("a pan ranks visible Wallet prices before decluttering and preserves ties", () => {
  const positions: Record<string, number> = { A: -1, B: 0, C: 200, D: 390, E: 391, F: 150 };
  const view = (offset: number) =>
    layoutStations(rows, (s) => ({ x: positions[s.id] + offset, y: 125 }), 390, 480);
  const first = view(0);
  assert.deepEqual(
    first.leaders.map((s) => s.id),
    ["B", "C", "D"],
  );
  assert.deepEqual(
    first.pins.map((p) => p.rank),
    [1, 2, 3, null],
  );
  assert.equal(first.pins[3].dot, true);
  assert.deepEqual(
    view(1).leaders.map((s) => s.id),
    ["A", "B", "C"],
  );
  assert.deepEqual(
    view(-1).leaders.map((s) => s.id),
    ["C", "D", "E"],
  );
});

test("all seven co-located prices fit at edges and clear the map controls and attribution", () => {
  for (const [width, height] of [
    [294, 245],
    [285, 270],
    [390, 480],
  ]) {
    for (const x of [0, width / 2, width]) {
      for (const y of [0, height / 2, height]) {
        const { pins } = layoutStations(crowded, () => ({ x, y }), width, height);
        assert.deepEqual(
          pins.map((p) => p.site),
          crowded,
        );
        assert.ok(pins.every((p) => p.x === x && p.y === y));
        checkLabels(pins, width, height);
      }
    }
  }
});

test("crowding never lets an isolated but dearer station displace a cheaper Wallet price", () => {
  const { pins } = layoutStations(
    crowded,
    (s) => (s.id === "J" ? { x: 320, y: 420 } : { x: 95, y: 87 }),
    390,
    480,
  );
  assert.deepEqual(
    pins.filter((p) => !p.dot).map((p) => p.site.id),
    ["A", "B", "C", "D", "E", "G", "H"],
  );
  assert.deepEqual(
    pins.filter((p) => p.dot).map((p) => p.site.id),
    ["I", "J", "F"],
  );
  assert.ok(pins.slice(7).every((p) => p.left === p.x && p.top === p.y));
  const moved = layoutStations(
    crowded,
    (s) => (s.id === "A" ? { x: -1, y: 0 } : { x: 95, y: 87 }),
    390,
    480,
  );
  assert.deepEqual(
    moved.pins.filter((p) => !p.dot).map((p) => p.site.id),
    ["B", "C", "D", "E", "G", "H", "I"],
  );
});

test("labels reflow when the first three divide a small viewport into narrow strips", () => {
  const y: Record<string, number> = { A: 66, B: 132, C: 192 };
  const { pins } = layoutStations(crowded, (s) => ({ x: 120, y: y[s.id] ?? 200 }), 294, 245);
  checkLabels(pins, 294, 245);
});

test("a sparse, empty or unmeasured map never promotes unavailable prices", () => {
  const project = () => ({ x: 100, y: 120 });
  const sparse = layoutStations(rows.slice(-2), project, 285, 270);
  assert.deepEqual(
    sparse.leaders.map((s) => s.id),
    ["E"],
  );
  assert.deepEqual(layoutStations(rows.slice(-1), project, 285, 270).leaders, []);
  assert.deepEqual(layoutStations(rows, project, 0, 0), { leaders: [], pins: [] });
  assert.deepEqual(
    layoutStations(rows, () => ({ x: NaN, y: 120 }), 285, 270),
    { leaders: [], pins: [] },
  );
});
