import test from "node:test";
import assert from "node:assert/strict";
import type { Board } from "../lib/board";
import { initialPreferences as prefs } from "../lib/demo-preferences";
import { estimateCadence } from "../lib/fuel-card";
import { LIVE_MODEL } from "../lib/live-forecast";
import { chartPrices, todayOutlook } from "../lib/today";

const now = Date.parse("2027-01-02T14:15:00Z"); // 00:15 in Brisbane
const day = Math.floor((now + 36_000_000) / 86_400_000);
const stationId = "100";
const prediction = {
  model: LIVE_MODEL, stationId, grade: "E10", checkedAt: now, tenths: 1799, archiveThrough: "2026-12-01",
  matchedSites: 80, day, samples: 40, weeks: 12,
  riseProbability: [.1,.13,.4,.54,.7], savingProbability: [.58,.6,.66,.7,.75],
  meanDeltaCpl: [-3,-3,3,5,8], decisions: ["WAIT","WAIT","FILL UP","FILL UP","FILL UP"],
} satisfies NonNullable<Board["livePrediction"]>;
const board: Board = {
  state:"ready", source:"qld", grade:"E10", checkedAt:now, validForMs:900000, livePrediction:prediction,
  selected: {id:stationId, name:"Stop", brand:"", address:"", km:0, tenths:1799, reportedAt:now},
  matches:1, rows:[], area:null, notice:"",
};

test("Today follows the checked station, price, grade and chosen horizon", () => {
  assert.equal(todayOutlook(board, prefs, now).kind, "rise");
  assert.equal(todayOutlook(board, {...prefs,forecastDays:2}, now).kind, "wait");
  assert.equal(todayOutlook({...board,livePrediction:{...prediction,decisions:Array(5).fill("WATCH")}},prefs,now).kind,"steady");
  for (const b of [
    {...board, selected:null}, {...board, livePrediction:undefined}, {...board, grade:"Diesel" as const},
    {...board, livePrediction:{...prediction, stationId:"200"}}, {...board, livePrediction:{...prediction, tenths:1800}},
  ]) assert.equal(todayOutlook(b,prefs,now).kind,"unknown");
  assert.equal(todayOutlook(board,prefs,now+1_800_000).kind,"unknown");
});

test("A visit is acknowledged on its Brisbane day only, without claiming a full tank", () => {
  const withVisit = (minutes: number) => {
    const fills = [{id:"f",vehicleId:"car",at:new Date(now-minutes*60000).toISOString()}];
    const cadence = estimateCadence(fills,"car",new Date(now).toISOString(),7);
    return todayOutlook(board,prefs,now,{cadence,fills});
  };
  assert.equal(withVisit(12).kind, "logged");
  assert.equal(withVisit(12).title, "Fuel-up recorded");
  assert.equal(withVisit(16).kind, "rise");
  assert.equal(withVisit(7*1440).kind, "due");
  assert.equal(todayOutlook(board,prefs,now).kind, "rise");
});

test("Station history preserves calendar gaps and does not join another station or forecast", () => {
  const history={day:day-2,station:[1819,null,1799],market:[1800,1800,1800]};
  const prices = chartPrices({...board, history},6);
  assert.deepEqual(prices.map(v=>v.price),[null,181.9,null,179.9,null,179.9]);
  assert.equal(prices[5].day, day);
  assert.ok(chartPrices({...board,history,selected:null},6).every(v=>v.price===null));
});
