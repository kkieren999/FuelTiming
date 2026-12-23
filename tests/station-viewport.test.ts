import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { MapSite } from "../lib/board";
import { initialPreferences } from "../lib/demo-preferences";
import { stationCards } from "../lib/station-cards";
import { layoutStations } from "../lib/station-viewport";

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

test("co-located leaders fit at edges and clear the map controls and attribution", () => {
  for (const [width, height] of [
    [285, 270],
    [390, 480],
  ]) {
    for (const x of [0, width / 2, width]) {
      for (const y of [0, height / 2, height]) {
        const { pins } = layoutStations(rows, () => ({ x, y }), width, height);
        assert.equal(pins.length, rows.length);
        for (const [index, pin] of pins.slice(0, 3).entries()) {
          const { left, top } = pin;
          assert.deepEqual([pin.x, pin.y, pin.rank, pin.dot], [x, y, index + 1, false]);
          assert.ok(left >= 45 && left <= width - 45 && top >= 17 && top <= height - 30 - 17);
          assert.ok(left + 45 <= width - 56 || top - 17 >= 156);
          for (const previous of pins.slice(0, index)) {
            assert.ok(Math.abs(left - previous.left) >= 90 || Math.abs(top - previous.top) >= 34);
          }
        }
        assert.ok(pins.slice(3).every((p) => p.dot && !p.rank));
      }
    }
  }
});

test("clear ordinary stations keep price labels while crowded stations keep their anchors", () => {
  const { pins } = layoutStations(
    rows,
    (s) => (s.id === "D" ? { x: 280, y: 400 } : { x: 100, y: 125 }),
    390,
    480,
  );
  assert.deepEqual(
    pins.map((p) => p.dot),
    [false, false, false, false, true, true],
  );
  assert.deepEqual([pins[4].left, pins[4].top], [100, 125]);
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
