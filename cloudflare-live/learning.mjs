// Nightly, private incremental learning. No raw learning records leave D1.
import seed from './learning-seed.mjs';
const DAY=86400000,AEST=36000000,HALF=90,MODEL='brisbane-adaptive-v1';
const empty=()=>Array(16).fill(0);
const valid=p=>Number.isInteger(p)&&p>=500&&p<=5000;
const q=(a,f)=>{const i=(a.length-1)*f,l=Math.floor(i);return a[l]+(a[Math.ceil(i)]-a[l])*(i-l)};
const stats=(prices,grade)=>{
 const s=seed.grades[grade];const a=Object.entries(prices).filter(([id,p])=>s.stations[id]&&valid(p)).map(([,p])=>p).sort((a,b)=>a-b);
 return a.length>=s.minCoverage?{count:a.length,q25:q(a,.25),q90:q(a,.9)}:null;
};
const bucket=(p,m)=>(p-m.q25<=40?0:p-m.q25<=160?1:2)+3*(m.q90-m.q25>=240?1:0);
const event=(p,future)=>{
 const d=future.map(x=>(x-p)/10);return [1,...d.map((_,i)=>Number(d.slice(0,i+1).some(x=>x>=10))),...d.map((_,i)=>Number(d.slice(0,i+1).some(x=>x<=-3))),...d];
};
function plus(a,b){for(let i=0;i<16;i++)a[i]+=b[i];return a}
const posterior=(historical,live,prior)=>{
 const n=historical[0],l=live?.[0]||0,hn=Math.min(prior,n);
 const r=[];
 for(let i=1;i<16;i++){const hist=historical[i]/n,x=live?.[i]||0;
  r.push((hist*hn+x)/(hn+l));}
 return r;
};
function forecast(grade,id,p,m,state,adaptive){
 const g=seed.grades[grade],station=g.stations[id],b=bucket(p,m),bin=g.bins[b];
 if(!station||!bin||!valid(p))return null;
 const a=posterior(station.slice(2),adaptive?state?.stations?.[id]:null,60);
 // Pooled outcomes are correlated within a single date; downweight by the
 // typical cohort size, and give the frozen regional prior 40 effective days.
 const raw=adaptive?state?.bins?.[b]:null;
 const weighted=raw?.map(x=>x/g.minCoverage);
 const c=posterior(bin,weighted,40);
 const v=a.map((x,i)=>.6*x+.4*c[i]);
 const riseProbability=v.slice(0,5),savingProbability=v.slice(5,10),meanDeltaCpl=v.slice(10);
 return {riseProbability,savingProbability,meanDeltaCpl,decisions:riseProbability.map((r,i)=>r>=.35||meanDeltaCpl[i]>=2?'FILL UP':savingProbability[i]>=.55&&r<=.15&&meanDeltaCpl[i]<=-2?'WAIT':'WATCH')};
}
function vector(f){return [...f.riseProbability,...f.savingProbability,...f.meanDeltaCpl]}
function score(vector,actual){
 let brier=0,rise=0,mae=0;
 for(let i=0;i<10;i++){const d=(vector[i]-actual[i+1])**2;brier+=d;if(i<5)rise+=d}
 for(let i=10;i<15;i++)mae+=Math.abs(vector[i]-actual[i+1]);
 return [brier/10,rise/5,mae/5];
}
const mean=(a,i)=>a.reduce((n,x)=>n+x[i],0)/a.length;
const freshState=()=>({day:null,trainedThrough:null,days:0,examples:0,stations:{},bins:{},scores:[]});
const dayString=d=>new Date(d*DAY).toISOString().slice(0,10);
export function statusOf(state){
 const scores=state.scores.slice(-42),days=scores.length;
 const base=days?mean(scores,1):null,candidate=days?mean(scores,2):null;
 const passed=days>=21&&candidate<=base-.002&&mean(scores,4)<=mean(scores,3)+.0005&&mean(scores,6)<=mean(scores,5)*1.05;
 return {mode:passed?'validated':days>=21?'held':'collecting',trainingThrough:state.trainedThrough==null?null:dayString(state.trainedThrough),trainingDays:state.days,
  validationDays:days,benchmarkBrier:base,candidateBrier:candidate,archiveThrough:seed.through};
}
function decayState(state,day){
 if(state.day===null)return;
 const f=2**(-(day-state.day)/HALF);
 for(const map of [state.stations,state.bins])for(const a of Object.values(map))for(let i=0;i<a.length;i++)a[i]*=f;
}
// A training day is processed only once. Score forecasts made five closes
// earlier BEFORE adding that now-mature outcome. Missing dates never bridge.
export function learnDay(grade,old,day,closes,priorPredictions){
 const state=old||freshState();if(state.day!==null&&day<=state.day)return null;
 const recent=closes.get(day),m=recent&&stats(recent,grade);
 // Clock is advanced even on thin days; no fabricated inputs.
 decayState(state,day);state.day=day;
 state.scores=state.scores.filter(s=>s[0]>=day-42);
 const six=Array.from({length:6},(_,i)=>closes.get(day-5+i));
 const ms=six.map(x=>x&&stats(x,grade));
 if(six.every(Boolean)&&ms.every(Boolean)){
  const first=six[0],market=ms[0],baseScores=[],candidateScores=[],before=state.examples;
  for(const [id,p] of Object.entries(first)){
   if(!seed.grades[grade].stations[id]||!valid(p))continue;
   const future=six.slice(1).map(x=>x[id]);if(!future.every(valid))continue;
   const e=event(p,future),pred=priorPredictions?.[id];
   if(pred){baseScores.push(score(pred[0],e));candidateScores.push(score(pred[1],e))}
   plus(state.stations[id]??=empty(),e);plus(state.bins[bucket(p,market)]??=empty(),e);state.examples++;
  }
  if(state.examples>before){state.days++;state.trainedThrough=day;}
  if(baseScores.length>=8)state.scores.push([day,...[0,1,2].flatMap(i=>[mean(baseScores,i),mean(candidateScores,i)])]);
 }
 let predictions={};
 if(m){
  // Rotate a deterministic validation subset, chosen without future prices.
  const ids=Object.keys(recent).filter(id=>seed.grades[grade].stations[id]&&valid(recent[id])).sort();
  if(ids.length){const start=(day*17)%ids.length;
   for(let i=0;i<Math.min(16,ids.length);i++){
    const id=ids[(start+i)%ids.length],p=recent[id],a=forecast(grade,id,p,m,state,false),b=forecast(grade,id,p,m,state,true);
    if(a&&b)predictions[id]=[vector(a),vector(b)];
   }
  }
 }
 return {state,predictions,status:statusOf(state)};
}
export async function trainGrade(db,grade,now=Date.now()){
 const last=Math.floor((now+AEST)/DAY)-1;
 const saved=await db.prepare('SELECT day,model_json FROM learning_state WHERE grade=?').bind(grade).first();
 const old=saved?JSON.parse(saved.model_json):freshState();
 const next=await db.prepare('SELECT MIN(day) AS day FROM training_daily WHERE grade=? AND day>? AND day<=?').bind(grade,old.day??0,last).first();
 if(!Number.isInteger(next?.day))return 'waiting';
 const day=next.day;
 const [rows,prior]=await Promise.all([db.prepare('SELECT day,prices_json FROM training_daily WHERE grade=? AND day BETWEEN ? AND ? ORDER BY day').bind(grade,day-5,day).all(),
  db.prepare('SELECT predictions_json FROM learning_validation WHERE grade=? AND day=?').bind(grade,day-5).first()]);
 const closes=new Map(rows.results.map(r=>[r.day,JSON.parse(r.prices_json)]));
 const result=learnDay(grade,old,day,closes,prior?JSON.parse(prior.predictions_json):null);
 if(!result)return 'skipped';
 // Each grade runs on a separate cron. Conditional state update and unique
 // origin prevent duplicate training if a scheduler retries the same day.
 await db.batch([
  db.prepare('INSERT OR IGNORE INTO learning_validation(grade,day,predictions_json) VALUES(?,?,?)').bind(grade,day,JSON.stringify(result.predictions)),
  db.prepare('INSERT INTO learning_state(grade,day,status_json,model_json) VALUES(?,?,?,?) ON CONFLICT(grade) DO UPDATE SET day=excluded.day,status_json=excluded.status_json,model_json=excluded.model_json WHERE learning_state.day<excluded.day').bind(grade,day,JSON.stringify(result.status),JSON.stringify(result.state)),
  db.prepare('DELETE FROM learning_validation WHERE grade=? AND day<?').bind(grade,day-7),
  db.prepare('DELETE FROM training_daily WHERE grade=? AND day<?').bind(grade,day-400)
 ]);
 return result.status.mode;
}
export function learningCapture(db,prior,checkedAt){
 // Snapshot only Brisbane E10/U91 and only reports considered valid for
 // training. All other licensed observations stay in the existing store.
 return db.prepare(`INSERT OR IGNORE INTO training_daily(day,grade,prices_json)
 SELECT ?,d.grade,json_group_object(json_extract(j.value,'$.id'),json_extract(j.value,'$.tenths'))
 FROM live_display d,json_each(d.items) j WHERE d.checked_at=? AND d.grade IN ('E10','U91')
 AND json_extract(j.value,'$.lat') BETWEEN -27.6 AND -27.35
 AND json_extract(j.value,'$.lng') BETWEEN 152.92 AND 153.16
 AND json_extract(j.value,'$.tenths') BETWEEN 500 AND 5000
 AND json_extract(j.value,'$.reportedAt') BETWEEN ? AND ?
 GROUP BY d.grade`).bind(prior,checkedAt,checkedAt-30*DAY,checkedAt);
}
export async function readLearning(db,grade,id,items,checkedAt,now){
 if(!seed.grades[grade])return {};
 let record;
 try{record=await db.prepare("SELECT day,status_json,json_extract(model_json,?) AS station,json_extract(model_json,'$.bins') AS bins FROM learning_state WHERE grade=?").bind('$."stations"."'+id+'"',grade).first()}catch{return {}}
 const info=record?JSON.parse(record.status_json):statusOf(freshState());
 const day=Math.floor((now+AEST)/DAY);
 const status={...info,mode:record&&(day-record.day>3||!info.trainingThrough||now-Date.parse(info.trainingThrough)>4*DAY)?'collecting':info.mode};
 if(!record||status.mode!=='validated'||!record.station)return {learning:status};
 const g=seed.grades[grade],prices={},matched=items.find(s=>s.id===id),s=g.stations[id];
 if(!s||!matched||Math.abs(s[0]-matched.lat)>.015||Math.abs(s[1]-matched.lng)>.015)return {learning:status};
 for(const x of items){const found=g.stations[x.id];if(found&&Math.abs(found[0]-x.lat)<=.015&&Math.abs(found[1]-x.lng)<=.015&&valid(x.tenths)&&x.reportedAt<=checkedAt&&x.reportedAt>=checkedAt-30*DAY)prices[x.id]=x.tenths}
 const m=stats(prices,grade),station=JSON.parse(record.station),bins=JSON.parse(record.bins);
 if(!m||!valid(prices[id])||station[0]<20)return {learning:status};
 const f=forecast(grade,id,prices[id],m,{stations:{[id]:station},bins},true);if(!f)return {learning:status};
 return {learning:status,livePrediction:{...f,model:MODEL,stationId:id,grade,checkedAt,tenths:prices[id],day:Math.floor((checkedAt+AEST)/DAY),
  archiveThrough:seed.through,matchedSites:m.count,samples:Math.floor(station[0]),weeks:0,learning:status}};
}

export { stats as adaptiveMarketStats, forecast as adaptiveForecast };
