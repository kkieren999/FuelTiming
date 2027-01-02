import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Board } from "../lib/board";
import { recentPriceRange, priceRadar, probabilityLabel, fillOutlook } from "../lib/dashboard-cycle";
import { CycleDial, TodayOrLater } from "../components/cycle-dial";
import { phase6At } from "../lib/phase6";
import { loadPhase6Replay } from "../server/phase6-replay";
import { cyclePrice } from "../server/cycle";
import { LIVE_MODEL } from "../lib/live-forecast";
import { frozenForecast, liveForecast } from "../lib/dashboard-personal";
import { recommend } from "../lib/personal-timing";
import { initialPreferences } from "../lib/demo-preferences";
import { estimateCadence } from "../lib/fuel-card";

const now = Date.parse("2026-12-24T13:00:00+10:00");
const stationId = "61477691";
const htmlProbability=(p:number)=>probabilityLabel(p).replace("<","&lt;").replace(">","&gt;");
const scores = { total: 0, pending: 0, incomplete: 0, fill: { hits: 0, scored: 0 }, watch: { hits: 0, scored: 0 }, retention: null };

function board(closes: (number | null)[], grade: Board["grade"] = "E10", modelRegion = true): Board {
  const day = 79;
  const selected = { id: stationId, name: "Liberty Annerley", address: "", brand: "Liberty", km: 0, tenths: closes.at(-1) ?? null, reportedAt: now };
  return {
    state: "ready", source: "demo", grade, checkedAt: now, validForMs: 60_000,
    selected, area: null, matches: 1, rows: [selected], notice: "",
    history: { day, station: closes, market: closes.map(() => 1909) },
    ...(modelRegion && { timing: { day, through: day, stepSeconds: 300, current: null, station: { scores, alerts: [] }, sample: { scores, alerts: [] } } }),
  };
}

test("dial uses trailing 60 station closes, not market prices or old outliers", () => {
  const b = board([1209, ...Array(56).fill(2099), 1659, 1699, null, 1699]);
  const r = recentPriceRange(b)!;
  assert.equal(r.days, 60);
  assert.equal(r.observed, 59);
  assert.equal(r.low, 1659);
  assert.equal(r.high, 2099);
  assert.equal(r.gap, 40);
  assert.equal(r.position, 40 / 440);
  assert.equal(r.label, "Near bottom");
});

test("a mid-range or near-peak price gets its corresponding observed-range label", () => {
  assert.equal(recentPriceRange(board([...Array(58).fill(1709), 2109, 1909]))?.label, "Mid-cycle");
  assert.equal(recentPriceRange(board([...Array(58).fill(1709), 2109, 2099]))?.label, "Near peak");
  const unsupported = board([...Array(58).fill(1709), 2109, 1719], "Diesel", false);
  const range = recentPriceRange(unsupported)!;
  assert.equal(range.label, "Near recent low");
  assert.equal(range.cyclical, false);
  assert.equal(priceRadar(unsupported, now, 2), null);
});

test("flat series has no false needle, and insufficient or mismatched observations abstain", () => {
  const flat = board(Array(60).fill(1709));
  assert.equal(recentPriceRange(flat)?.position, null);
  assert.equal(recentPriceRange(flat)?.label, "Stable price");
  const html = renderToStaticMarkup(createElement(CycleDial, { board: flat }));
  assert.match(html, /Stable price/);
  assert.doesNotMatch(html, /<circle|NaN|Infinity/);
  assert.equal(recentPriceRange(board(Array(29).fill(1709))), null);
  assert.equal(recentPriceRange(board([...Array(20).fill(null), ...Array(40).fill(1709)])), null);
  assert.equal(recentPriceRange(board([...Array(59).fill(1709), null])), null);
  const b = board(Array(60).fill(1709));
  assert.equal(recentPriceRange({ ...b, selected: { ...b.selected!, tenths: 1809 } }), null);
  assert.equal(recentPriceRange({ ...b, history: { ...b.history!, day: 78 } }), null);
  assert.equal(recentPriceRange({ ...b, source: "qld" }), null);
});

test("dial markup has current quote, low and high and a finite gauge marker", () => {
  const b = board([...Array(58).fill(2099), 1659, 1699]);
  const html = renderToStaticMarkup(createElement(CycleDial, { board: b }));
  assert.match(html, /Cycle position/);
  assert.match(html, /169\.9/);
  assert.match(html, /165\.9/);
  assert.match(html, /209\.9/);
  assert.match(html, /4\.0¢/);
  assert.match(html, /<circle/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

test("risk card uses the exact frozen station quote probabilities and effective horizon", () => {
  const b = board(Array.from({ length: 80 }, (_, d) => cyclePrice(stationId, "E10", d)));
  b.phase6 = phase6At(loadPhase6Replay("E10"), stationId, 79, b.selected!.tenths)!;
  const f = b.phase6;
  assert.ok(f);
  assert.deepEqual(priceRadar(b, now, null), { horizon: 1, rise: f.riseProbability[0], saving: f.savingProbability[0], consistentlyCheap: f.consistentlyCheap });
  assert.equal(priceRadar(b, now, 0)?.horizon, 1);
  for (let h = 1; h <= 5; h++) {
    const radar = priceRadar(b, now, h)!;
    assert.equal(radar.horizon, h);
    assert.equal(radar.rise, f.riseProbability[h - 1]);
    assert.equal(radar.saving, f.savingProbability[h - 1]);
  }
  const html = renderToStaticMarkup(createElement(TodayOrLater, { board: b, now, horizon: 2, litres: 45 }));
  assert.match(html, /Today or later\?/);
  assert.match(html, /Next 2 days/);
  assert.match(html, /Compared with today’s pump price/);
  assert.match(html, /simulated estimates/);
  assert.match(html, /Based on your usual 45 L fill/);
  assert.match(html, /Chance of saving/);
  assert.match(html, /Chance of paying extra/);
  assert.ok(html.includes(htmlProbability(f.savingProbability[1])));
  assert.ok(html.includes(htmlProbability(f.riseProbability[1])));
  assert.match(html, /\$1\.35<span> or more/);
  assert.match(html, /\$4\.50<span> or more/);
  assert.equal(priceRadar({ ...b, phase6: undefined }, now, 2), null);
  assert.equal(priceRadar({ ...b, phase6: { ...f, stationId: "other" } }, now, 2), null);
  assert.equal(priceRadar({ ...b, phase6: { ...f, riseProbability: [0, 1, 0, 1, 1] } }, now, 2), null);
  assert.equal(priceRadar(b, now + 30 * 60_000, 2), null);
  assert.equal(priceRadar(b, now, 6), null);
  assert.equal(renderToStaticMarkup(createElement(TodayOrLater, { board: { ...b, phase6: undefined }, now, horizon: 2, litres: 45 })), "");
});

test("rounded risk percentages avoid presenting small nonzero probabilities as certainty", () => {
  assert.equal(probabilityLabel(.00152), "<1%");
  assert.equal(probabilityLabel(.998), ">99%");
  assert.equal(probabilityLabel(.143), "14%");
});

test("Today or later uses unchanged price-event thresholds and real frozen probabilities for each fill size and horizon", () => {
  const b = board(Array.from({length:80},(_,d)=>cyclePrice(stationId,"E10",d)));
  b.phase6 = phase6At(loadPhase6Replay("E10"),stationId,79,b.selected!.tenths)!;
  const f = b.phase6;
  for (const litres of [5,25,45,60,100]) {
    for (const h of [null,0,1,2,3,4,5]) {
      const expectedH = h || 1;
      const result = fillOutlook(b,now,h,litres)!;
      assert.equal(result.horizon,expectedH);
      assert.equal(result.saving,f.savingProbability[expectedH-1]);
      assert.equal(result.rise,f.riseProbability[expectedH-1]);
      assert.equal(result.minimumSavingCents,3*litres);
      assert.equal(result.minimumExtraCostCents,10*litres);
      assert.equal(result.litres,litres);
    }
  }
  const render=(litres:number,horizon:number|null)=>renderToStaticMarkup(createElement(TodayOrLater,{board:b,now,horizon,litres}));
  const at60=render(60,2);
  assert.match(at60,/Based on your usual 60 L fill/);
  assert.match(at60,/\$1\.80<span> or more/);
  assert.match(at60,/\$6\.00<span> or more/);
  // Updating the user's volume changes money, never the forecast probability.
  assert.ok(at60.includes(htmlProbability(f.savingProbability[1])));
  assert.ok(at60.includes(htmlProbability(f.riseProbability[1])));
  assert.match(render(45,null),/Next 24 hours/);
  assert.match(render(45,0),/informational only/);
  assert.match(render(45,5),/Next 5 days/);
  for(const invalid of [0,4,101,45.5,NaN,Infinity]) {
    assert.equal(fillOutlook(b,now,2,invalid),null);
    assert.equal(render(invalid,2),"");
  }
  assert.equal(fillOutlook({...b,source:"qld"},now,2,45),null);
  assert.equal(fillOutlook({...b,grade:"Diesel"},now,2,45),null);
  assert.equal(fillOutlook(b,now+30*60_000,2,45),null);
  assert.equal(fillOutlook({...b,phase6:{...f,stationId:"unmatched"}},now,2,45),null);
});

test("combined timing card defaults to informational 24 hours, with no verdict before confirmation", () => {
  const b = board(Array.from({ length: 80 }, (_, d) => cyclePrice(stationId, "E10", d)));
  b.phase6 = phase6At(loadPhase6Replay("E10"), stationId, 79, b.selected!.tenths)!;
  const rec = recommend({policy:"personal_soft_zero", fills:[], vehicleId:"car", stationId, grade:"E10",
    now:new Date(now).toISOString(), confirmation:null, quote:frozenForecast(b,now)});
  assert.equal(rec.action,"CHECK RANGE");
  const html = renderToStaticMarkup(createElement(TodayOrLater, {
    board:b, now, horizon:rec.horizon, litres:45, recommendation:rec,
    rangeControl:createElement("button",null,"When do you need fuel?"), unavailable:"No price forecast available right now.",
  }));
  assert.match(html,/Next 24 hours/);
  assert.match(html,/informational only/);
  assert.match(html,/When do you need fuel\?/);
  assert.equal((html.match(/<h2>/g)??[]).length,1);
  assert.match(html,/data-action="CHECK RANGE"/);
  assert.match(html,/Check your fuel range/);
  assert.ok(html.indexOf('data-action="CHECK RANGE"') < html.indexOf('ft-outlook-panels'));
  assert.doesNotMatch(html,/>Worth waiting<\/strong>|>Fill up<\/strong>|class="ft-outlook-review"/);
});

test("the combined card reflects confirmed decisions and preserves forecast abstention", () => {
  const b = board(Array.from({ length: 80 }, (_, d) => cyclePrice(stationId, "E10", d)));
  b.phase6 = phase6At(loadPhase6Replay("E10"), stationId, 79, b.selected!.tenths)!;
  const observation = new Date(now).toISOString();
  const rec = (days:number, quote:ReturnType<typeof frozenForecast>) => recommend({
    policy:"personal_soft_zero", fills:[], vehicleId:"car", stationId, grade:"E10", now:observation,
    confirmation:{vehicleId:"car", confirmedAt:observation, maxSafeWaitDays:days}, quote,
  });
  const render=(board:Board, recommendation:ReturnType<typeof rec>)=>renderToStaticMarkup(createElement(TodayOrLater,{
    board, now, horizon:recommendation.horizon, litres:45, recommendation,
    rangeControl:createElement("button",null,"When do you need fuel?"), unavailable:"No price forecast available right now.",
  }));
  const quote=frozenForecast(b,now)!;
  assert.ok(quote);
  const fill=rec(0,quote);
  assert.equal(fill.action,"FILL UP");
  assert.match(render(b,fill),/>Fill up<\/strong>/);
  assert.doesNotMatch(render(b,fill),/>Worth waiting<\/strong>/);
  const wait=rec(2,{...quote,consistentlyCheap:true,waitCostCpl:[0,0,0,0,0]});
  assert.equal(wait.action,"WAIT");
  const waiting=render(b,wait);
  assert.match(waiting,/Next 2 days/);
  assert.match(waiting,/>Worth waiting<\/strong>/);
  assert.match(waiting,/next simulated update/);
  assert.match(waiting,/Recheck the price and your fuel range/);
  assert.match(waiting,/Recheck at<\/span><strong>Next simulated update/);
  assert.match(waiting,/Before discounts/);
  assert.match(waiting,/Both price events can occur/);
  assert.ok(waiting.indexOf('data-action="WAIT"') < waiting.indexOf('ft-outlook-panels'));
  assert.ok(waiting.indexOf('ft-outlook-panels') < waiting.indexOf('ft-outlook-review'));
  assert.ok(waiting.indexOf('ft-outlook-review') < waiting.indexOf('When do you need fuel?'));
  assert.doesNotMatch(waiting,/<time /);
  assert.doesNotMatch(render(b,fill),/class="ft-outlook-review"/);
  const missing={...b,phase6:undefined};
  const watch=rec(2,frozenForecast(missing,now));
  assert.equal(watch.action,"WATCH");
  const withoutForecast=render(missing,watch);
  assert.match(withoutForecast,/No price forecast available right now/);
  assert.match(withoutForecast,/When do you need fuel\?/);
  assert.match(withoutForecast,/>Watch prices<\/strong>/);
  assert.doesNotMatch(withoutForecast,/Chance of saving|Chance of paying extra|Worth waiting|class="ft-outlook-review"/);
});

test("dial shows only the eligible discounted headline price; cycle position stays on pump prices", () => {
  const b = board([...Array(58).fill(2099),1659,1699]);
  b.selected = {...b.selected!, brand:"7-Eleven",name:"7-Eleven Test"};
  const date = "2026-12-24";
  const prefs = {...initialPreferences,enabled:["linkt"]};
  const render=(board:Board, preferences=initialPreferences, day=date)=>renderToStaticMarkup(createElement(CycleDial,{board,prefs:preferences,date:day}));
  const pump=render(b);
  const discounted=render(b,prefs);
  assert.match(pump,/169\.9 cents per litre, simulated pump price/);
  assert.match(discounted,/163\.9 cents per litre, simulated price with Linkt Rewards/);
  assert.match(discounted,/With Linkt Rewards/);
  assert.match(discounted,/Pump low/);
  assert.match(discounted,/165\.9/);
  assert.match(discounted,/209\.9/);
  assert.match(discounted,/4\.0¢/);
  assert.equal(pump.match(/<circle[^>]+\/>/)?.[0],discounted.match(/<circle[^>]+\/>/)?.[0]);
  const lock={...initialPreferences,lock:{grade:"E10" as const,price:150,start:date}};
  assert.match(render(b,lock),/150\.0 cents per litre, simulated price with 7-Eleven Fuel Lock/);
  assert.doesNotMatch(render(b,lock,"2026-12-31"),/With 7-Eleven Fuel Lock/);
  assert.doesNotMatch(render(b,{...prefs,grade:"U91"}),/With Linkt Rewards/);
  assert.doesNotMatch(render({...b,selected:{...b.selected!,brand:"Liberty",name:"Liberty Annerley"}},prefs),/With Linkt Rewards/);
  const unavailable=render({...b,selected:{...b.selected!,tenths:null}},prefs);
  assert.match(unavailable,/Pump price unavailable/);
  assert.doesNotMatch(unavailable,/With Linkt Rewards/);
});

test("live gauge compares a current quote with real observed closes across the archive gap",()=>{
 const checkedAt=Date.parse("2027-01-01T05:00:00Z"), day=Math.floor((checkedAt+36000000)/86400000)-1;
 const prices=[...Array(58).fill(2399),1975,...Array(31).fill(null)];
 const base=board(Array(60).fill(1900));
 const live:Board={...base,source:"qld",checkedAt,validForMs:1800000,timing:undefined,history:undefined,selected:{...base.selected!,tenths:1975,reportedAt:checkedAt-1000},
  combinedHistory:{day,station:prices,market:Array(90).fill(null)}};
 const r=recentPriceRange(live,checkedAt)!;
 assert.equal(r.observed,59);assert.equal(r.low,1975);assert.equal(r.high,2399);assert.equal(r.position,0);assert.equal(r.liveWindow?.missing,31);
 assert.equal(r.label,"Near bottom");assert.match(renderToStaticMarkup(createElement(CycleDial,{board:live,now:checkedAt})),/31 missing days/);
 const low=recentPriceRange({...live,selected:{...live.selected!,tenths:1895}},checkedAt)!;
 assert.equal(low.label,"Below observed low");assert.equal(low.position,0);assert.equal(low.gap,-80);
 const high=recentPriceRange({...live,selected:{...live.selected!,tenths:2500}},checkedAt)!;
 assert.equal(high.label,"Above observed high");assert.equal(high.position,1);
 assert.equal(recentPriceRange(live,checkedAt+1800000),null);
 assert.equal(recentPriceRange({...live,selected:{...live.selected!,reportedAt:checkedAt-31*86400000}},checkedAt),null);
 assert.equal(recentPriceRange({...live,combinedHistory:{day,station:[...Array(29).fill(2000),...Array(61).fill(null)],market:Array(90).fill(null)}},checkedAt),null);
});

function liveOutlookBoard(): Board {
  const b=board(Array(80).fill(1799));
  return {...b,source:"qld",timing:undefined,history:undefined,livePrediction:{
    model:LIVE_MODEL,stationId,grade:"E10",checkedAt:now,tenths:1799,archiveThrough:"2026-12-01",
    matchedSites:80,day:Math.floor((now+36_000_000)/86_400_000),samples:40,weeks:12,
    riseProbability:[.10,.13,.40,.54,.70],savingProbability:[.58,.60,.66,.70,.75],
    meanDeltaCpl:[-3,-3,3,5,8],decisions:["WAIT","WAIT","FILL UP","FILL UP","FILL UP"],
  }};
}

test("live price outlook defaults to three days and shows a concrete refill recommendation", () => {
  const b=liveOutlookBoard();
  const render=(forecastDays?:1|2|3|4|5)=>renderToStaticMarkup(createElement(TodayOrLater,{
    board:b,now,horizon:5,litres:45,forecastDays,onForecastDays:()=>{},
  }));
  const first=render();
  assert.match(first,/Fuel outlook/);
  assert.match(first,/aria-pressed="true">3 days/);
  assert.match(first,/ft-forecast-advice" data-action="FILL UP" data-forecast="true"/);
  assert.match(first,/Fill up today/);
  assert.match(first,/<summary>Prediction details/);
  assert.ok(first.includes(htmlProbability(.66)));
  assert.ok(first.includes(htmlProbability(.40)));
  const tomorrow=render(1);
  assert.match(tomorrow,/aria-pressed="true">1 day/);
  assert.match(tomorrow,/ft-forecast-advice" data-action="WAIT" data-forecast="true"/);
  assert.match(tomorrow,/Fill up tomorrow/);
  assert.match(tomorrow,/Only wait if you have enough fuel/);
  assert.ok(tomorrow.includes(htmlProbability(.10)));
  assert.equal((tomorrow.match(/aria-pressed="true"/g)??[]).length,1);
  assert.doesNotMatch(tomorrow,/Keep watching prices|ft-forecast-signals/);
  const stale=renderToStaticMarkup(createElement(TodayOrLater,{
    board:b,now:now+30*60_000,horizon:5,litres:45,forecastDays:3,onForecastDays:()=>{},unavailable:"No forecast",
  }));
  assert.match(stale,/No forecast/);
  assert.match(stale,/Fill up today if needed/);
  assert.match(stale,/data-forecast="false"/);
  assert.doesNotMatch(stale,/ft-forecast-period|Prediction details|Fill up tomorrow/);
});

test("the live forecast selector never extends a confirmed personal fill-now deadline",()=>{
  const b=liveOutlookBoard();
  const at=new Date(now).toISOString();
  const rec=recommend({policy:"personal_soft_zero",fills:[],vehicleId:"car",stationId,grade:"E10",now:at,
    confirmation:{vehicleId:"car",confirmedAt:at,maxSafeWaitDays:0},quote:liveForecast(b,now)});
  assert.equal(rec.action,"FILL UP");
  const html=renderToStaticMarkup(createElement(TodayOrLater,{
    board:b,now,horizon:rec.horizon,litres:45,forecastDays:2,onForecastDays:()=>{},recommendation:rec,
  }));
  assert.match(html,/Personal timing/);
  assert.match(html,/ft-outlook-recommendation" data-action="FILL UP"/);
  assert.doesNotMatch(html,/ft-forecast-advice|Fill up tomorrow/);
});

test("live card automatically uses logged routine and keeps the selected forecast figures independent",()=>{
  const b=liveOutlookBoard();
  const cadence=estimateCadence([{id:"f",vehicleId:"car",at:new Date(now-5*86_400_000).toISOString()}],"car",new Date(now).toISOString(),7);
  const html=renderToStaticMarkup(createElement(TodayOrLater,{
    board:b,now,horizon:null,litres:45,forecastDays:5,onForecastDays:()=>{},cadence,
  }));
  assert.match(html,/aria-pressed="true">5 days/);
  // Personal outlook ends on day 2 while the five-day rise probability remains in details.
  assert.match(html,/ft-forecast-advice" data-action="WAIT" data-forecast="true"/);
  assert.match(html,/Fill up tomorrow/);
  assert.match(html,/Estimated next refill/);
  assert.match(html,/In about 2 days/);
  assert.match(html,/next 2 daily closes/);
  assert.ok(html.includes(htmlProbability(.70)));
  assert.doesNotMatch(html,/Personal timing|Set waiting limit|Plan a refill/);
  const due=estimateCadence([{id:"f",vehicleId:"car",at:new Date(now-7*86_400_000).toISOString()}],"car",new Date(now).toISOString(),7);
  const dueHTML=renderToStaticMarkup(createElement(TodayOrLater,{
    board:b,now,horizon:null,litres:45,forecastDays:1,onForecastDays:()=>{},cadence:due,
  }));
  assert.match(dueHTML,/ft-forecast-advice" data-action="FILL UP" data-forecast="true"/);
  assert.match(dueHTML,/Fill up today/);
  assert.match(dueHTML,/Check your fuel gauge/);
  const staleHTML=renderToStaticMarkup(createElement(TodayOrLater,{
    board:b,now:now+30*60_000,horizon:null,litres:45,cadence:due,unavailable:"No forecast",
  }));
  assert.match(staleHTML,/No forecast/);
  assert.match(staleHTML,/Fill up today/);
  assert.match(staleHTML,/data-forecast="false"/);
  assert.doesNotMatch(staleHTML,/Prediction details|Fill up tomorrow/);
});
