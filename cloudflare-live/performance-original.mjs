// Generated from lib/live-forecast.ts using Node stripTypeScriptTypes.
/** Historical analogue forecast for current reported Brisbane petrol prices.
 * No synthetic closes, no bridging missing days, no Phase 6 replay outputs. */
                                       
                                                                                                              
                                                                                 
                                                                                                                  
                                                       
export const LIVE_MODEL = "brisbane-historical-analogue-v1"         ;
export const ADAPTIVE_MODEL = "brisbane-adaptive-v1"         ;
                                                                                                                                                                                                                      
export const TRAINING_DAYS = 365;
const ANALOGUE_WEIGHT = .4;
const DAY = 86_400_000;
const AEST = 36_000_000;
const HORIZONS = 5;
const valid = (p         )              => typeof p === "number" && Number.isFinite(p) && p >= 50 && p <= 500;
const inArea = (s                         ) => s.lat >= -27.6 && s.lat <= -27.35 && s.lng >= 152.92 && s.lng <= 153.16;
const quantile = (a                   , q        ) => {
  const i = (a.length - 1) * q, low = Math.floor(i), f = i - low;
  return a[low] * (1-f) + a[Math.ceil(i)] * f;
};
                                                                            
export function marketStats(values                          )                     {
  const a = values.filter(valid).sort((x,y)=>x-y);
  return a.length >= 50 ? {count:a.length,q25:quantile(a,.25),q50:quantile(a,.5),q90:quantile(a,.9)} : null;
}
                            
                                                                
                                                                                         
  
export function prepareArchive(archive         , grade            )               {
  const length = Math.round((Date.parse(archive.end)-Date.parse(archive.start))/DAY)+1;
  if(!Number.isInteger(length)||length<365||length>5000) throw Error("Invalid historical archive");
  const stations = new Map                       ();
  for (const s of archive.stations) {
    if (!inArea(s)||!/^\d{1,15}$/.test(s.id)||!Array.isArray(s.prices?.[grade])||s.prices[grade].length!==length||!s.prices[grade].some(valid))continue;
    stations.set(s.id,s);
  }
  const rows = [...stations.values()];
  const stats = Array.from({length},(_,i)=>marketStats(rows.map(s=>s.prices[grade][i])));
  const counts = stats.filter((x)                  =>!!x).map(x=>x.count).sort((a,b)=>a-b);
  if(!counts.length)throw Error("Archive coverage unavailable");
  return {grade,start:archive.start,end:archive.end,length,stations,stats,minCoverage:Math.max(50,Math.ceil(quantile(counts,.5)*.65))};
}
// Relative geography and market spread capture the price cycle, while a lightly
// weighted absolute lower quartile guards against a very different price regime.
                                                      
const features = (p       ,m            )         => [(p-m.q25)/8,(m.q50-m.q25)/8,(m.q90-m.q25)/12,m.q25/25];
const distance = (a        ,b        ) => a.reduce((sum,x,i)=>sum+(x-b[i])**2,0);
                                                                                                           
export function examplesFor(archive             , id       , through=archive.length-1)            {
  const prices=archive.stations.get(id)?.prices[archive.grade];
  if(!prices)return [];
  const examples           =[];
  for(let day=0;day+HORIZONS<=Math.min(through,archive.length-1);day++){
    const p=prices[day],m=archive.stats[day];
    if(!valid(p)||!m||m.count<archive.minCoverage)continue;
    const future=prices.slice(day+1,day+1+HORIZONS);
    if(future.length!==HORIZONS||!future.every(valid))continue;
    const deltas=future.map(x=>x-p);
    examples.push({day,feature:features(p,m),rises:deltas.map((_,i)=>deltas.slice(0,i+1).some(x=>x>=10-1e-9)),
      savings:deltas.map((_,i)=>deltas.slice(0,i+1).some(x=>x<=-3+1e-9)),deltas});
  }
  return examples;
}
                                                                                                                                                              
/** Explicit, conservative price policy; no recommendation to wait when evidence is mixed. */
export function verdict(rise       ,saving       ,mean       )             {
  if(rise>=.35||mean>=2)return "FILL UP";
  if(saving>=.55&&rise<=.15&&mean<=-2)return "WAIT";
  return "WATCH";
}
export function analogueEstimate(examples                    , p       , m            )               {
  if(!valid(p)||m.count<50)return null;
  const f=features(p,m);
  const nearest=examples.map(e=>({e,d:distance(f,e.feature)})).filter(x=>x.d<=9).sort((a,b)=>a.d-b.d||b.e.day-a.e.day);
  // Adjacent station-days from one price cycle are not independent evidence.
  const byWeek=new Map               ();const picked          =[];
  for(const {e} of nearest){
    const week=Math.floor(e.day/7),count=byWeek.get(week)??0;
    if(count>=3)continue;
    byWeek.set(week,count+1);picked.push(e);
    if(picked.length===48)break;
  }
  if(picked.length<30||byWeek.size<10)return null;
  const n=picked.length;
  const riseProbability=Array.from({length:HORIZONS},(_,i)=>(1+picked.filter(e=>e.rises[i]).length)/(n+2));
  const savingProbability=Array.from({length:HORIZONS},(_,i)=>(1+picked.filter(e=>e.savings[i]).length)/(n+2));
  const meanDeltaCpl=Array.from({length:HORIZONS},(_,i)=>picked.reduce((s,e)=>s+e.deltas[i],0)/n);
  return {samples:n,weeks:byWeek.size,riseProbability,savingProbability,meanDeltaCpl,
    decisions:riseProbability.map((r,i)=>verdict(r,savingProbability[i],meanDeltaCpl[i]))};
}
/** Shrink current-condition estimates toward the same station's all-condition
 * frequencies to limit overconfidence during changing fuel market regimes. */
export function estimate(examples                    , p       , m            )               {
  const match=analogueEstimate(examples,p,m);
  if(!match||examples.length<30)return null;
  const n=examples.length, blend=(analog       ,base       )=>ANALOGUE_WEIGHT*analog+(1-ANALOGUE_WEIGHT)*base;
  const riseProbability=match.riseProbability.map((r,i)=>blend(r,(1+examples.filter(e=>e.rises[i]).length)/(n+2)));
  const savingProbability=match.savingProbability.map((s,i)=>blend(s,(1+examples.filter(e=>e.savings[i]).length)/(n+2)));
  const meanDeltaCpl=match.meanDeltaCpl.map((d,i)=>blend(d,examples.reduce((sum,e)=>sum+e.deltas[i],0)/n));
  return {...match,riseProbability,savingProbability,meanDeltaCpl,
    decisions:riseProbability.map((r,i)=>verdict(r,savingProbability[i],meanDeltaCpl[i]))};
}
                                                                                                                            
                                                                                                                       
/** Today's report is provisional, but it is compared only with that site's real
 * historical closes. The historical archive's gap is never forward-filled. */
export function predictLive(archive             , sites                    , id       , checkedAt       )                     {
  if(!Number.isFinite(checkedAt)||checkedAt<=Date.parse(archive.end)+DAY-AEST)return null;
  const station=archive.stations.get(id),live=sites.find(s=>s.id===id);
  const validLive=(s         )=>inArea(s)&&valid(s.tenths===null?null:s.tenths/10)&&typeof s.reportedAt==="number"&&
    Number.isFinite(s.reportedAt)&&s.reportedAt<=checkedAt&&checkedAt-s.reportedAt<=30*DAY;
  if(!station||!live||!validLive(live)||Math.abs(station.lat-live.lat)>.015||Math.abs(station.lng-live.lng)>.015)return null;
  const seen=new Set        ();
  const comparable=sites.filter(s=>{if(seen.has(s.id)||!archive.stations.has(s.id)||!validLive(s))return false;seen.add(s.id);return true;});
  const m=marketStats(comparable.map(s=>s.tenths /10));
  if(!m||m.count<archive.minCoverage)return null;
  // Use the most recent 365 *calendar* days available before the date gap.
  // After 90 days without an updated archive, withhold rather than extrapolate.
  if(checkedAt-(Date.parse(archive.end)+DAY-AEST)>90*DAY)return null;
  const today=Math.floor((checkedAt+AEST)/DAY);
  const first=today-Math.round(Date.parse(archive.start)/DAY)-TRAINING_DAYS;
  const forecast=estimate(examplesFor(archive,id).filter(e=>e.day>=first),live.tenths /10,m);
  if(!forecast)return null;
  return {...forecast,model:LIVE_MODEL,stationId:id,grade:archive.grade,checkedAt,tenths:live.tenths ,
    archiveThrough:archive.end,matchedSites:m.count,day:today};
}

                                                                          
/** Show the archive and actual live station closes on one dated chart. Never
 * assign a current intraday quote to yesterday or splice a Brisbane median
 * into the Queensland market line. Unknown calendar dates remain null. */
export function combinedDailyHistory(archive             ,id       ,checkedAt       ,live        )                 {
  const s=archive.stations.get(id);if(!s||!Number.isFinite(checkedAt))return live;
  const day=Math.floor((checkedAt+AEST)/DAY)-1,start=day-89;
  const archiveStart=Math.round(Date.parse(archive.start)/DAY),archiveEnd=Math.round(Date.parse(archive.end)/DAY);
  const liveStart=live?live.day-live.station.length+1:Infinity;
  const station                =[],market                =[];
  let hasHistorical=false;
  for(let d=start;d<=day;d++){
    const stored=d>=liveStart&&live&&d<=live.day;
    const historical=d>=archiveStart&&d<=archiveEnd?s.prices[archive.grade][d-archiveStart]:null;
    if(stored){station.push(live .station[d-liveStart]??null);market.push(live .market[d-liveStart]??null)}
    else if(valid(historical)){station.push(Math.round(historical*10));market.push(null);hasHistorical=true}
    else{station.push(null);market.push(null)}
  }
  return hasHistorical?{day,station,market}:live;
}
