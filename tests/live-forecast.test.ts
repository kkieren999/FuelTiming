import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TodayOrLater } from "../components/cycle-dial";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ADAPTIVE_MODEL, prepareArchive, examplesFor, estimate, predictLive, combinedDailyHistory, type Archive } from "../lib/live-forecast";
import { currentForecast } from "../lib/dashboard-personal";
import { priceRadar } from "../lib/dashboard-cycle";
import { recommend, forecastVerdict } from "../lib/personal-timing";
import type { Board } from "../lib/board";

const archive:Archive=JSON.parse(gunzipSync(readFileSync("data/brisbane.json.gz")).toString());
const prepared=prepareArchive(archive,"E10"), id="61401545";
const checkedAt=Date.parse("2027-01-01T04:00:00Z");
const last=prepared.length-1;
// An archive-derived fixture, NOT a live-data export. The same live model
// contract is separately verified against the production feed in the browser.
const sites=[...prepared.stations.values()].map(s=>({id:s.id,lat:s.lat,lng:s.lng,
  tenths:s.prices.E10[last]===null?null:Math.round(s.prices.E10[last]!*10),reportedAt:checkedAt-1000}));
const prediction=predictLive(prepared,sites,id,checkedAt);
test("analogue predictions use only fully matured examples through the training cutoff",()=>{
  const through=364,ex=examplesFor(prepared,id,through);
  assert.ok(ex.length>30);assert.ok(ex.every(x=>x.day+5<=through));
  assert.ok(ex.every(x=>x.rises.length===5&&x.savings.length===5&&x.deltas.length===5));
  assert.ok(prediction);assert.equal(prediction.stationId,id);assert.equal(prediction.checkedAt,checkedAt);
  assert.ok(prediction.samples>=30&&prediction.weeks>=10);
  for(const p of [prediction.riseProbability,prediction.savingProbability])
    assert.ok(p.every((v,i)=>v>=0&&v<=1&&(i===0||v>=p[i-1])));
});
test("prediction rejects insufficient market coverage, stale reports, unknown stations, and old archives",()=>{
  assert.equal(predictLive(prepared,sites.slice(0,10),id,checkedAt),null);
  assert.equal(predictLive(prepared,sites,"999999",checkedAt),null);
  const stale=sites.map(s=>s.id===id?{...s,reportedAt:checkedAt-31*86400000}:s);
  assert.equal(predictLive(prepared,stale,id,checkedAt),null);
  const later=checkedAt+100*86400000;
  assert.equal(predictLive(prepared,sites.map(s=>({...s,reportedAt:later-1000})),id,later),null);
});
test("history preserves the December gap and never copies the live quote into daily closes",()=>{
  const history=combinedDailyHistory(prepared,id,checkedAt);
  assert.ok(history);const midnight=Math.floor((checkedAt+36000000)/86400000);
  assert.equal(history.day,midnight-1);assert.equal(history.station.length,90);
  assert.equal(history.station.at(-1),null);
  assert.ok(history.station.slice(-31).every(x=>x===null));
  assert.ok(history.station.slice(0,-31).some(x=>x!==null));
  assert.ok(history.market.every(x=>x===null));
  const live=combinedDailyHistory(prepared,id,checkedAt+86400000,{day:midnight,station:[1949],market:[1955]});
  assert.deepEqual(live?.station.slice(-2),[null,1949]);assert.equal(live?.market.at(-1),1955);
});
function board():Board{
  assert.ok(prediction);
  const selected=sites.find(s=>s.id===id)!;
  return {state:"ready",source:"qld",grade:"E10",checkedAt,validForMs:1800000,
    selected:{...selected,name:"Fixture",address:"",brand:"",km:0},area:null,matches:0,rows:[],notice:"fixture",livePrediction:prediction};
}
test("live forecast cannot be reused for another fuel, site, changed quote or stale feed",()=>{
  const b=board(),now=checkedAt+1000;
  assert.ok(currentForecast(b,now));assert.ok(priceRadar(b,now,1));
  assert.equal(currentForecast({...b,grade:"U91"},now),null);
  assert.equal(currentForecast({...b,selected:{...b.selected!,id:"other"}},now),null);
  assert.equal(currentForecast({...b,selected:{...b.selected!,tenths:b.selected!.tenths!+1}},now),null);
  assert.equal(currentForecast(b,checkedAt+1800000),null);
  assert.equal(priceRadar(b,checkedAt+1800000,1),null);
});
test("live decisions use their own rule and expire at the next freshness limit",()=>{
  const liveBoard=board();
  liveBoard.livePrediction={...liveBoard.livePrediction!,decisions:["WAIT","WAIT","WAIT","WAIT","WAIT"]};
  const quote=currentForecast(liveBoard,checkedAt+1000)!;
  assert.equal(forecastVerdict(quote,1,1,true),"WAIT");
  const base={policy:"phase6" as const,fills:[],vehicleId:"car",stationId:id,grade:"E10",quote,
    confirmation:{vehicleId:"car",confirmedAt:new Date(checkedAt+1000).toISOString(),maxSafeWaitDays:2}};
  const result=recommend({...base,now:new Date(checkedAt+2000).toISOString()});
  assert.equal(result.action,"WAIT");
  assert.equal(Date.parse(result.nextReviewAt!),checkedAt+1800000);
  const markup=renderToStaticMarkup(createElement(TodayOrLater,{board:liveBoard,now:checkedAt+2000,horizon:result.horizon,forecastDays:3,onForecastDays:()=>{},litres:45,recommendation:result,rangeControl:createElement("button",null,"Waiting limit")}));
  const review=new Intl.DateTimeFormat("en-AU",{timeZone:"Australia/Brisbane",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}).format(new Date(result.nextReviewAt!));
  assert.ok(markup.includes('<time dateTime="'+result.nextReviewAt+'">'+review+' AEST</time>'));
  assert.match(markup,/aria-pressed="true">3 days/);
  assert.match(markup,/Estimates for the next 3 daily closes/);
  assert.equal(result.horizon,2);
  assert.match(markup,/Est. chance of saving/);
  assert.ok(markup.indexOf('ft-outlook-recommendation" data-action="WAIT"')<markup.indexOf('ft-outlook-panels'));
  assert.match(markup,/ft-outlook-recommendation" data-action="WAIT"/);
  assert.ok(markup.indexOf('ft-outlook-review')<markup.indexOf('Waiting limit'));
  const later=recommend({...base,session:result.session,now:new Date(checkedAt+1800000).toISOString()});
  assert.equal(later.action,"WATCH");
});

test("adaptive prediction requires a validated fresh learning record",()=>{
  const b=board(), f=b.livePrediction!, now=checkedAt+1000;
  const info={mode:"validated" as const,trainingThrough:"2026-12-31",trainingDays:40,validationDays:21,benchmarkBrier:.12,candidateBrier:.11,archiveThrough:f.archiveThrough};
  const learned={...f,model:ADAPTIVE_MODEL,samples:25,weeks:0,learning:info};
  assert.ok(currentForecast({...b,livePrediction:learned},now));
  assert.equal(currentForecast({...b,livePrediction:{...learned,learning:{...info,validationDays:20}}},now),null);
  assert.equal(currentForecast({...b,livePrediction:{...learned,learning:{...info,trainingThrough:"2026-12-20"}}},now),null);
  assert.equal(currentForecast({...b,livePrediction:{...learned,learning:{...info,trainingThrough:"bad"}}},now),null);
});
