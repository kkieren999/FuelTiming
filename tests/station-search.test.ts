import { strict as assert } from "node:assert";
import { test } from "node:test";
import { demoBoard } from "../hosted/board";
import { buildTape } from "../hosted/tape";
import { stationSearch } from "../lib/station-search";
import { parseFilters, project } from "../server/board";
import { demoFeed } from "../server/demo";

const tape = buildTape();
const now = Date.UTC(2026, 0, 1);
const liberty = "61477691";
const matching = (q: string) => tape.sites.filter(stationSearch(q)).map((site) => site.id);

test("Liberty Oil Annerley works beyond the radius with either grade", async () => {
  const feed = demoFeed(() => now);
  const catalogue = await feed.catalogue();
  const quotes = await feed.prices(catalogue);
  const snapshot = { sites: catalogue.sites, checkedAt: now, catalogueAt: now, quotes };
  for (const grade of ["E10", "U91"]) {
    const params = new URLSearchParams({ grade, q: "Liberty Oil Annerley", radius: "5" });
    const board = demoBoard(tape, 0, now, now, params);
    assert.equal(board?.state, "ready");
    assert.equal(board.matches, 1);
    assert.equal(board.rows[0].id, liberty);
    assert.ok(board.rows[0].km! > 5);
    assert.equal(board.rows[0].name, "Liberty Annerley");
    const projection = project(snapshot, "demo", parseFilters(params)!, now, "");
    assert.equal(projection.state, "ready");
    assert.deepEqual(projection.rows, board.rows);
    params.set("q", "Liberty Annerley");
    assert.deepEqual(demoBoard(tape, 0, now, now, params), board);
  }
});

test("Replay and the board recognise spellings, punctuation and street suffixes", () => {
  for (const [id, queries] of [
    [
      liberty,
      [
        "  LIBERTY  Oil,  annerley ",
        "LibertyOil Annerley",
        "LibertyAnnerley",
        "Annerley / Liberty-Oil",
        "338 Ipswich Road Annerley",
        "liberty 4103",
      ],
    ],
    ["61401605", ["BP Annerley", "B.P. Annerley", "British Petroleum Annerley"]],
    ["61401180", ["United Petroleum Sherwood", "Sherwood UnitedPetroleum"]],
    ["61401440", ["Metro Fuels Sunnybank", "Sunnybank Metro Petroleum"]],
    ["61401545", ["FreedomFuels Mt Gravatt", "Freedom Fuels Mount Gravatt"]],
    ["61401197", ["U-Go Rocklea", "U Go Rocklea", "UGO Rocklea"]],
    [
      "61401185",
      [
        "7-Eleven Fairfield Gardens",
        "7 eleven Fairfield Gardens",
        "711 Fairfield Gardens",
        "7/11 Fairfield Gardens",
        "Seven Eleven Fairfield Gardens",
        "180 Fairfield Rd",
      ],
    ],
    ["61401398", ["Shell Mt Gravatt 1582", "Shell Mount Gravatt 1582"]],
  ] as const) {
    for (const q of queries) {
      assert.deepEqual(matching(q), [id], q);
      const board = demoBoard(tape, 0, now, now, new URLSearchParams({ q }));
      assert.equal(board?.state, "ready");
      assert.deepEqual(
        board.rows.map((s) => s.id),
        [id],
        q,
      );
    }
  }
});

test("every catalogue entry is still searchable by its own details", () => {
  for (const site of tape.sites) {
    for (const field of [site.name, site.brand, site.address, site.suburb, site.postcode]) {
      assert.ok(stationSearch(field)(site), site.name + " · " + field);
    }
  }
});

test("aliases still require the right brand, location and extra search terms", () => {
  assert.deepEqual(matching("oil Annerley"), [liberty]);
  assert.deepEqual(matching("B.P. Oil Annerley"), []);
  assert.deepEqual(matching("Liberty Petroleum Annerley"), []);
  assert.deepEqual(matching("United Fuels Sunnybank"), []);
  assert.deepEqual(matching("Liberty Oil Annerley 4122"), []);
  assert.deepEqual(matching("Liberty Oil Annerley unknown"), []);
  assert.deepEqual(matching("711 Annerley"), []);
});

test("blank search clears the filter, punctuation alone matches nothing", () => {
  assert.equal(matching("  ").length, tape.sites.length);
  assert.deepEqual(matching(" . / - "), []);
});

test("regional search finds surrounding suburbs without following city names on distant roads", () => {
  for (const [area, suburb] of [
    ["Townsville", "Aitkenvale"],
    ["Cairns", "Smithfield"],
    ["Gold Coast", "Southport"],
    ["Sunshine Coast", "Maroochydore"],
    ["Mt Isa", "Townview"],
  ]) {
    assert.ok(
      tape.sites.filter(stationSearch(area)).some((s) => s.suburb === suburb),
      area,
    );
  }
  const shop = {
    name: "BP",
    brand: "BP",
    address: "1 Townsville Road",
    suburb: "Woree",
    postcode: "4868",
  };
  assert.ok(stationSearch("BP Cairns")(shop));
  assert.ok(stationSearch("4868")(shop));
  assert.ok(!stationSearch("Townsville")(shop));
  assert.ok(!stationSearch("BP Townsville")(shop));
  assert.ok(stationSearch("Townsville Rd")(shop));
  assert.ok(!stationSearch("Cairns Rd")(shop));
  assert.ok(!stationSearch("4103")({ ...shop, address: "4103 Main Road" }));
});
