import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { MapSite } from "../lib/board";
import { initialPreferences } from "../lib/demo-preferences";
import { stationCards } from "../lib/station-cards";
import { displayPins, layoutStations, previewPins, type StationPin } from "../lib/station-viewport";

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

function checkLabels(pins: StationPin[], width: number, height: number, count = 5) {
  assert.deepEqual(
    pins.map((p) => p.rank),
    [1, 2, 3, null, null, null, null, null, null, null],
  );
  const labels = pins.filter((p) => !p.dot);
  assert.equal(labels.length, count);
  for (const [index, { left, top }] of labels.entries()) {
    assert.ok(left >= 45 && left <= width - 45 && top >= 18 && top <= height - 30 - 18);
    assert.ok(left + 45 <= width - 56 || top - 18 >= 206);
    for (const previous of labels.slice(0, index)) {
      assert.ok(Math.abs(left - previous.left) >= 90 || Math.abs(top - previous.top) >= 36);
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

test("the five cheapest labels plus a selection clear controls and attribution even at edges", () => {
  for (const [width, height] of [
    [254, 160],
    [294, 245],
    [285, 270],
    [390, 480],
  ]) {
    for (const x of [0, width / 2, width]) {
      for (const y of [0, height / 2, height]) {
        const { pins } = layoutStations(crowded, () => ({ x, y }), width, height, "J");
        assert.deepEqual(
          pins.map((p) => p.site),
          crowded,
        );
        assert.ok(pins.every((p) => p.x === x && p.y === y));
        checkLabels(pins, width, height, 6);
      }
    }
  }
});

test("a compact map can fit all five labels and a tapped sixth station above attribution", () => {
  const pins = layoutStations(crowded, () => ({ x: 127, y: 80 }), 254, 160, "I").pins;
  checkLabels(pins, 254, 160, 6);
  const labels = pins.filter((pin) => !pin.dot);
  assert.deepEqual(
    labels.map((pin) => pin.site.id),
    ["A", "B", "C", "D", "E", "I"],
  );
  for (const [i, pin] of labels.entries()) {
    assert.ok(pin.left >= 49 && pin.left + 45 + 6 <= 254 - 56);
    assert.ok(pin.top >= 22 && pin.top + 18 <= 160 - 34);
    for (const other of labels.slice(0, i)) {
      assert.ok(Math.abs(pin.left - other.left) >= 96 || Math.abs(pin.top - other.top) >= 42);
    }
  }
});

test("the fixed preview puts the selection first, then the next cheapest unique stations", () => {
  const pins = layoutStations(crowded, () => ({ x: 100, y: 90 }), 254, 160).pins;
  const original = structuredClone(pins);
  const ids = (id?: string) => previewPins(pins, id).map((pin) => pin.site.id);
  assert.deepEqual(ids(), ["A", "B", "C"]);
  assert.deepEqual(ids("A"), ["A", "B", "C"]);
  assert.deepEqual(ids("B"), ["B", "A", "C"]);
  assert.deepEqual(ids("C"), ["C", "A", "B"]);
  assert.deepEqual(ids("J"), ["J", "A", "B"]);
  assert.deepEqual(ids("F"), ["F", "A", "B"]);
  assert.deepEqual(ids("offscreen"), ["A", "B", "C"]);
  assert.deepEqual(previewPins(pins.slice(0, 2), "B"), [pins[1], pins[0]]);
  assert.deepEqual(previewPins(pins.slice(0, 1), "A"), [pins[0]]);
  assert.deepEqual(previewPins([], "J"), []);
  assert.deepEqual(pins, original);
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
    ["A", "B", "C", "D", "E"],
  );
  assert.deepEqual(
    pins.filter((p) => p.dot).map((p) => p.site.id),
    ["G", "H", "I", "J", "F"],
  );
  assert.ok(pins.slice(5).every((p) => p.left === p.x && p.top === p.y));
  const moved = layoutStations(
    crowded,
    (s) => (s.id === "A" ? { x: -1, y: 0 } : { x: 95, y: 87 }),
    390,
    480,
  );
  assert.deepEqual(
    moved.pins.filter((p) => !p.dot).map((p) => p.site.id),
    ["B", "C", "D", "E", "G"],
  );
});

test("a priced or unavailable dot gains a sixth label without changing ranks or pin order", () => {
  const view = (id?: string) => layoutStations(crowded, () => ({ x: 140, y: 110 }), 294, 245, id);
  const initial = view();
  checkLabels(initial.pins, 294, 245);
  for (const id of ["G", "J", "F"]) {
    const { pins, leaders } = view(id);
    assert.deepEqual(leaders, initial.leaders);
    assert.deepEqual(
      pins.map((p) => p.site),
      crowded,
    );
    assert.deepEqual(
      pins.filter((p) => !p.dot).map((p) => p.site.id),
      ["A", "B", "C", "D", "E", id],
    );
    checkLabels(pins, 294, 245, 6);
  }
  for (const id of ["A", "B", "C", "D", "E"]) assert.deepEqual(view(id), initial);
});

test("an offscreen selection stays hidden and unavailable labels never receive a rank", () => {
  const project = (s: MapSite) => ({ x: s.id === "J" ? 391 : 130, y: 125 });
  assert.deepEqual(
    layoutStations(crowded, project, 390, 480, "J"),
    layoutStations(crowded, project, 390, 480),
  );
  const sparse = layoutStations(rows.slice(-2), project, 390, 480, "F");
  assert.deepEqual(
    sparse.pins.map((p) => [p.site.id, p.rank, p.dot]),
    [
      ["E", 1, false],
      ["F", null, false],
    ],
  );
  assert.deepEqual(
    sparse.leaders.map((s) => s.id),
    ["E"],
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

test("statewide dot thinning preserves the five lowest prices, preview, and a selected dot", () => {
  const statewide = Array.from({ length: 1800 }, (_, i) => ({ ...rows[0], id: String(i) }));
  const { pins } = layoutStations(
    statewide,
    (s) => ({ x: s.id === "1200" ? 160 : 100, y: 100 }),
    390,
    480,
    "1780",
  );
  const visible = displayPins(pins);
  assert.deepEqual(
    visible.map((pin) => pin.site.id),
    ["0", "1", "2", "3", "4", "5", "1200", "1780"],
  );
  assert.equal(visible.filter((p) => !p.dot).length, 6);
  assert.deepEqual(previewPins(visible, "1780"), previewPins(pins, "1780"));
  assert.equal(pins.length, 1800);
  const street = pins.slice(0, 25);
  assert.equal(displayPins(street), street);
});
