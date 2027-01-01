// Prospective model scorecards. Only aggregate metrics leave D1.
import compressed from './performance-seed.mjs';
import {estimate,marketStats} from './performance-original.mjs';
import {adaptiveMarketStats,adaptiveForecast} from './learning.mjs';
const DAY=86400000,AEST=36000000;
const iso=d=>new Date(d*DAY).toISOString().slice(0,10);
const valid=p=>Number.isInteger(p)&&p>=500&&p<=5000;
export async function panelFor(grade){
 const bytes=Uint8Array.from(atob(compressed[grade]),c=>c.charCodeAt(0));
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
function cohort(prices,reference){
 const a=reference.cohort.map(id=>prices[id]).filter(valid).map(p=>p/10);
 const m=marketStats(a);return m&&m.count>=reference.minCoverage?m:null;
}
export function originalForecast(reference,id,day,prices,m){
 const end=Date.parse(reference.end)+DAY-AEST,close=(day+1)*DAY-AEST-1;
 if(close<=end||close-end>90*DAY||!m||!valid(prices[id]))return null;
 const first=day-Math.round(Date.parse(reference.start)/DAY)-365;
 const examples=(reference.panel[id]||[]).filter(row=>row[0]>=first).map(row=>{
  const d=row.slice(5);
  return {day:row[0],feature:row.slice(1,5),deltas:d.map(x=>x/10),
   rises:d.map((_,i)=>d.slice(0,i+1).some(x=>x>=100)),savings:d.map((_,i)=>d.slice(0,i+1).some(x=>x<=-30))};
 });
 return estimate(examples,prices[id]/10,m);
}
const compact=f=>f?{rise:f.riseProbability,saving:f.savingProbability,delta:f.meanDeltaCpl,action:f.decisions[4]}:null;
export function originForecasts(reference,grade,day,prices,state){
 const m=cohort(prices,reference),a=adaptiveMarketStats(prices,grade),forecasts={};
 if(!m||!a||state.day!==day)return forecasts;
 for(const id of Object.keys(reference.panel)){
  const p=prices[id];if(!valid(p))continue;
  const original=originalForecast(reference,id,day,prices,m),adaptive=adaptiveForecast(grade,id,p,a,state,true);
  if(original||adaptive)forecasts[id]={p,original:compact(original),adaptive:compact(adaptive)};
 }
 return forecasts;
}
const empty=()=>({n:0,brier:0,mae:0,fillN:0,fillWins:0,fillNet:0,waitN:0,waitWins:0,waitNet:0,watchN:0});
function addScore(acc,f,p,future){
 if(!f)return;
 acc.n++;
 const changes=future.map(x=>(x-p)/10);
 for(let i=0;i<5;i++){
  const rise=Number(changes.slice(0,i+1).some(x=>x>=10)),saving=Number(changes.slice(0,i+1).some(x=>x<=-3));
  acc.brier+=((f.rise[i]-rise)**2+(f.saving[i]-saving)**2)/10;
  acc.mae+=Math.abs(f.delta[i]-changes[i])/5;
 }
 const d=changes[4];
 if(f.action==='FILL UP'){acc.fillN++;acc.fillWins+=Number(d>0);acc.fillNet+=d}
 else if(f.action==='WAIT'){acc.waitN++;acc.waitWins+=Number(d<0);acc.waitNet-=d}
 else acc.watchN++;
}
export function scoreOrigin(reference,day,forecasts,closes){
 const out={original:empty(),adaptive:empty(),pairedOriginal:empty(),pairedAdaptive:empty(),incomplete:0};
 const series=Array.from({length:6},(_,i)=>closes.get(day+i));
 if(!series.every(x=>x&&cohort(x,reference))){out.incomplete=Object.keys(forecasts).length;return out;}
 for(const [id,f] of Object.entries(forecasts)){
  const actual=series.map(x=>x[id]);
  if(actual[0]!==f.p||!actual.every(valid)){out.incomplete++;continue;}
  const future=actual.slice(1);
  addScore(out.original,f.original,f.p,future);addScore(out.adaptive,f.adaptive,f.p,future);
  if(f.original&&f.adaptive){addScore(out.pairedOriginal,f.original,f.p,future);addScore(out.pairedAdaptive,f.adaptive,f.p,future)}
 }
 return out;
}
export async function trackPerformance(db,grade,now=Date.now()){
 const last=Math.floor((now+AEST)/DAY)-1;
 const [latest,model,existing]=await Promise.all([
  db.prepare('SELECT MAX(day) AS day FROM training_daily WHERE grade=? AND day<=?').bind(grade,last).first(),
  db.prepare('SELECT day,model_json FROM learning_state WHERE grade=?').bind(grade).first(),
  db.prepare('SELECT 1 AS present FROM performance_origins WHERE grade=? AND day=? UNION ALL SELECT 1 AS present FROM performance_scores WHERE grade=? AND day=? LIMIT 1').bind(grade,last,grade,last).first()
 ]);
 if(!Number.isInteger(latest?.day))return 'waiting';
 const prior=await db.prepare('SELECT day,predictions_json FROM performance_origins WHERE grade=? AND day<=? ORDER BY day LIMIT 3').bind(grade,latest.day-5).all();
 const create=!existing&&model?.day===last&&latest.day===last;
 if(!create&&!prior.results.length)return 'waiting';
 const reference=await panelFor(grade);
 // Score only forecasts saved at their original daily-close date. A missed
 // origin is not backfilled with the model from a later date.
 const writes=[];
 for(const p of prior.results){
  const rows=await db.prepare('SELECT day,prices_json FROM training_daily WHERE grade=? AND day BETWEEN ? AND ? ORDER BY day').bind(grade,p.day,p.day+5).all();
  const closes=new Map(rows.results.map(r=>[r.day,JSON.parse(r.prices_json)]));
  const scored=scoreOrigin(reference,p.day,JSON.parse(p.predictions_json),closes);
  writes.push(db.prepare('INSERT OR IGNORE INTO performance_scores(grade,day,summary_json) VALUES(?,?,?)').bind(grade,p.day,JSON.stringify(scored)));
  writes.push(db.prepare('DELETE FROM performance_origins WHERE grade=? AND day=?').bind(grade,p.day));
 }
 if(create){
  const row=await db.prepare('SELECT prices_json FROM training_daily WHERE grade=? AND day=?').bind(grade,last).first();
  if(row){
   const forecasts=originForecasts(reference,grade,last,JSON.parse(row.prices_json),JSON.parse(model.model_json));
   const count=Object.keys(forecasts).length;
   if(count)writes.push(db.prepare('INSERT OR IGNORE INTO performance_origins(grade,day,case_count,predictions_json) VALUES(?,?,?,?)').bind(grade,last,count,JSON.stringify(forecasts)));
  }
 }
 if(writes.length){
  writes.push(db.prepare('DELETE FROM performance_scores WHERE grade=? AND day<?').bind(grade,last-400));
  await db.batch(writes);
 }
 return writes.length?'updated':'waiting';
}
function sum(to,from){for(const k of Object.keys(to))to[k]+=Number(from?.[k]||0)}
function result(a){
 return {cases:a.n,brier:a.n?a.brier/a.n:null,mae:a.n?a.mae/a.n:null,
  fill:{cases:a.fillN,wins:a.fillWins,netCpl:a.fillN?a.fillNet/a.fillN:null},
  wait:{cases:a.waitN,wins:a.waitWins,netCpl:a.waitN?a.waitNet/a.waitN:null},
  watch:a.watchN,netCpl:a.fillN+a.waitN?(a.fillNet+a.waitNet)/(a.fillN+a.waitN):null};
}
export function summarize(rows,last,days){
 const original=empty(),adaptive=empty(),pairedOriginal=empty(),pairedAdaptive=empty();
 let scoredDays=0,pairedDays=0,incomplete=0,through=null;
 for(const r of rows){
  if(r.day+5<last-days+1||r.day+5>last)continue;
  const s=JSON.parse(r.summary_json);for(const [a,b] of [[original,s.original],[adaptive,s.adaptive],[pairedOriginal,s.pairedOriginal],[pairedAdaptive,s.pairedAdaptive]])sum(a,b);
  incomplete+=s.incomplete||0;
  if(s.original.n||s.adaptive.n){scoredDays++;through=Math.max(through??0,r.day+5)}
  if(s.pairedOriginal.n)pairedDays++;
 }
 return {days,scoredDays,pairedDays,through:through===null?null:iso(through),incomplete,original:result(original),adaptive:result(adaptive),
   pairedOriginal:result(pairedOriginal),pairedAdaptive:result(pairedAdaptive)};
}
export async function readPerformance(db,now=Date.now()){
 const last=Math.floor((now+AEST)/DAY)-1;
 const [rows,pending,learning]=await Promise.all([
  db.prepare('SELECT grade,day,summary_json FROM performance_scores WHERE day BETWEEN ? AND ? ORDER BY day').bind(last-94,last-5).all(),
  db.prepare('SELECT grade,COUNT(*) AS days,SUM(case_count) AS cases,MAX(day) AS latest FROM performance_origins GROUP BY grade').all(),
  db.prepare('SELECT grade,status_json FROM learning_state').all()
 ]);
 const grades={};
 for(const grade of ['E10','U91']){
  const r=rows.results.filter(x=>x.grade===grade),p=pending.results.find(x=>x.grade===grade),l=learning.results.find(x=>x.grade===grade);
  // Only bounded, grade-level statistics and training dates reach the app.
  const info=l?JSON.parse(l.status_json):null;
  grades[grade]={panelSize:8,pendingDays:p?.days??0,pendingCases:p?.cases??0,latestOrigin:p?.latest!=null?iso(p.latest):null,
   trainingThrough:info?.trainingThrough??null,trainingMode:info?.mode??'collecting',
   periods:{30:summarize(r,last,30),90:summarize(r,last,90)}};
 }
 return {state:'ready',asOf:iso(last),grades};
}
