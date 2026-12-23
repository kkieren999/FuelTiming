import assert from "node:assert/strict";
import test from "node:test";
import { isLockActive, isSevenEleven, offers, quote, type FuelLock } from "../lib/discounts";
import type { Station } from "../lib/types";

function station(brand: string, name = brand): Station {
  return {
    id: "1",
    brand,
    name,
    address: "",
    suburb: "",
    postcode: "",
    lat: -27.5,
    lng: 153.1,
    prices: { E10: [], U91: [] },
  };
}

const servo = station("7 Eleven", "7-Eleven Mount Gravatt");
const lock: FuelLock = { price: 159.9, grade: "E10", start: "2025-12-30" };
const day = "2026-01-04";
const all = offers.map(({ id }) => id);

test("premium, diesel and specialist products use the correct discount or stay at pump price", () => {
  const freedom = station("Freedom Fuels");
  for (const grade of ["P95", "P98"] as const)
    assert.equal(quote(freedom, grade, 199.9, 45, day, all, null).price, 189.9);
  assert.equal(quote(freedom, "Diesel", 199.9, 45, day, all, null).price, 191.9);
  assert.equal(quote(servo, "PremiumDiesel", 199.9, 45, day, all, lock).price, 193.9);
  assert.equal(quote(station("Caltex"), "LPG", 99.9, 45, day, all, null).discount, 4);
  for (const grade of ["LPG", "E85", "Opal"] as const) {
    assert.equal(quote(servo, grade, 199.9, 45, day, all, { ...lock, grade }).discount, 0);
    assert.equal(quote(freedom, grade, 199.9, 45, day, all, null).discount, 0);
  }
});

test("7-Eleven variants identify the same network, excluding other Mobil retailers", () => {
  for (const name of ["7-Eleven", "7 Eleven", "7ELEVEN"]) {
    assert.ok(isSevenEleven(station(name)));
  }
  assert.ok(!isSevenEleven(station("Mobil", "Mobil 7-Eleven Street")));
});

test("a lock covers seven calendar days for the same grade, including the start date", () => {
  assert.ok(isLockActive(lock, "E10", lock.start));
  assert.ok(isLockActive(lock, "E10", "2026-01-05"));
  for (const date of ["2025-12-29", "2026-01-06", "bad date"]) {
    assert.ok(!isLockActive(lock, "E10", date));
  }
  assert.ok(!isLockActive({ ...lock, start: "2025-02-29" }, "E10", "2025-03-01"));
  assert.ok(!isLockActive({ ...lock, price: NaN }, "E10", day));
  assert.ok(!isLockActive(lock, "U91", day));
  assert.ok(!isLockActive(null, "E10", day));
});

test("a lock never raises the price and saves at most 25 cents per litre", () => {
  assert.deepEqual(quote(servo, "E10", 140, 50, day, [], lock), {
    price: 140,
    discount: 0,
    isLock: false,
    offer: null,
  });
  assert.deepEqual(quote(servo, "E10", 199.9, 50, day, all, lock), {
    price: 174.9,
    discount: 25,
    isLock: true,
    offer: "7-Eleven Fuel Lock",
  });
  assert.equal(quote(servo, "E10", 172.8, 50, day, all, lock).discount, 12.9);
  assert.equal(quote(servo, "U91", 172.8, 50, day, [], lock).discount, 0);
});

test("Linkt, Budget Direct and a lock are alternatives, with a tie preserving the lock", () => {
  assert.equal(quote(servo, "E10", 169.9, 100, day, ["budget"], null).offer, "Budget Direct");
  assert.deepEqual(quote(servo, "E10", 165.9, 5, day, all, lock), {
    price: 159.9,
    discount: 6,
    isLock: false,
    offer: "Linkt Rewards",
  });
  assert.equal(quote(servo, "E10", 166, 5, day, all, lock).isLock, true);
  assert.equal(quote(servo, "E10", 162.9, 5, day, all, lock).price, 156.9);
});

test("Origin and Everyday Rewards combine at EG only and add up to 6 cents", () => {
  const eg = station("EG Ampol");
  for (const id of ["woolworths", "origin"]) {
    assert.equal(quote(eg, "U91", 159.9, 50, day, [id], null).price, 155.9);
  }
  assert.equal(quote(eg, "U91", 159.9, 50, day, all, null).price, 153.9);
  const foodary = station("Ampol", "Ampol Foodary Carina");
  assert.equal(quote(foodary, "E10", 159.9, 50, day, all, null).price, 155.9);
  assert.equal(quote(foodary, "E10", 159.9, 50, day, ["origin"], null).discount, 0);
});

test("only enabled offers apply, even at matched sites", () => {
  const freedom = station("Freedom Fuels", "Freedom Fuels Mt Gravatt");
  assert.equal(quote(freedom, "E10", 163.9, 50, day, [], lock).price, 163.9);
  assert.equal(quote(freedom, "E10", 163.9, 50, day, all, lock).price, 155.9);
  for (const name of ["Caltex", "Pacific Fuel Solutions", "Coles Express", "Shell Reddy Express"]) {
    assert.equal(quote(station(name), "U91", 169.9, 50, day, all, lock).discount, 4);
  }
  for (const name of ["Unknown", "Independent", "Ampol", "Shell", "BP"]) {
    assert.equal(quote(station(name), "E10", 169.9, 50, day, all, lock).discount, 0);
  }
});
