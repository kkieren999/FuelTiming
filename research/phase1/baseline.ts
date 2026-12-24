// Run the production engine without changing its thresholds or alert schedule.
// Separate year groups use past warm-up history, but no outcome extends past
// its evaluation interval. Optional archive path permits exact shipped replay.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { analyse } from "../../lib/forecast";
import type { Market, Grade } from "../../lib/types";
const input = process.argv[2] ?? ".data/phase1/prepared/brisbane-research.json.gz";
const data: Market = JSON.parse(gunzipSync(readFileSync(input)).toString());
const idx = (date: string) => (Date.parse(date) - Date.parse(data.start)) / 86400000;
const periods: [string, string, string][] = [["All", data.start, data.end]];
for(let year=Number(data.start.slice(0,4)); year<=Number(data.end.slice(0,4));year++) {
  periods.push([String(year), `${year}-01-01`, `${year}-12-31`]);
}
for(const [label,start,end] of [["2019–23","2019-01-01","2023-12-31"],
   ["2025–26","2025-01-01","2026-11-30"]]) periods.push([label,start,end]);
const result=[];
for(const grade of ["E10","U91"] as Grade[]) {
  const engine=analyse(data,grade);
  const scheduled = new Map<string, Map<number, string>>();
  engine.forEachForecast(0, idx(data.end), (id, day, outlook) => {
    if (outlook.alert) {
      if (!scheduled.has(id)) scheduled.set(id, new Map());
      scheduled.get(id)!.set(day, outlook.alert.kind);
    }
  });
  // Compare actual pre-outcome alert schedule with a truncated input.
  // Keep station IDs and coordinates fixed, to isolate temporal leakage.
  const prefixEnd = Math.floor(idx(data.end) * 0.65);
  const prefix = {...data, end:new Date(Date.parse(data.start)+prefixEnd*86400000).toISOString().slice(0,10),
    stations:data.stations.map(s=>({...s, prices:{E10:s.prices.E10.slice(0,prefixEnd+1),U91:s.prices.U91.slice(0,prefixEnd+1)}}))};
  let prefixCount=0;
  analyse(prefix,grade).forEachForecast(0,prefixEnd,(id,day,outlook)=>{
    if (outlook.alert) {
      if (scheduled.get(id)?.get(day)!==outlook.alert.kind) throw new Error("Prefix schedule mismatch");
      prefixCount++;
    }
  });
  const fullPrefixCount=[...scheduled.values()].reduce((n,m)=>n+[...m.keys()].filter(day=>day<=prefixEnd).length,0);
  if(prefixCount!==fullPrefixCount) throw new Error("Prefix schedule count mismatch");
  const byPeriod=[];
  for(const [label, start, end] of periods) {
    const from=Math.max(0,idx(start)), through=Math.min(idx(data.end),idx(end));
    if (from>through-7) continue;
    const { entries,...summary }=engine.sampleAlerts(through,from);
    // Actual published alerts, including ones whose own future is unknown.
    // For an arrival, buy on the first Fill up through the deadline, otherwise
    // at the deadline. This deliberately does not use scored entries as decisions.
    const policies=[3,7].map(h=>{
      let n=0, sumPaid=0, sumRegret=0, expensive=0, nearBest=0;
      for(const s of data.stations) {
        const prices=s.prices[grade], decisions=scheduled.get(s.id);
        for(let day=from;day+7<=through;day++) {
          const span=prices.slice(day,day+8);
          if(span.some(p=>p==null))continue;
          const v=span.map(p=>Math.round(10*p!));
          const oracle=Math.min(...v.slice(0,h+1));
          let lag=0;
          while(lag<h && decisions?.get(day+lag)!=="Fill up")lag++;
          const paid=v[lag], regret=paid-oracle;
          n++;sumPaid+=paid;sumRegret+=regret;
          if(paid-v[0]>=100)expensive++;
          if(regret<=20)nearBest++;
        }
      }
      return {days:h,n,meanPaid:n?sumPaid/(10*n):null,meanRegret:n?sumRegret/(10*n):null,
        expensiveMistake10:n?expensive/n:null,within2OfBest:n?nearBest/n:null};
    });
    byPeriod.push({label,from:new Date(Date.parse(data.start)+from*86400000).toISOString().slice(0,10),
      through:new Date(Date.parse(data.start)+through*86400000).toISOString().slice(0,10),...summary, policies,
      horizonBreakdown:[3,5,7].map(h=>({days:h,
        originalHits:entries.filter(e=>e.hit && e.leadDays!<=h).length,
        fillHits:entries.filter(e=>e.kind==="Fill up"&&e.hit&&e.leadDays!<=h).length}))});
  }
  result.push({grade,prefixAudit:{through:prefix.end,matchedAlerts:prefixCount,passed:true},periods:byPeriod});
}
console.log(JSON.stringify({start:data.start,end:data.end,sites:data.stations.length,results:result},null,2));
