import {strict as assert} from "node:assert";
import {test} from "node:test";
import {DatabaseSync,type SQLInputValue} from "node:sqlite";
import {readdirSync,readFileSync} from "node:fs";
import {buildTape} from "../hosted/tape";
import {decodeShadow,readinessChecks,shadowPanel,issuePredictions,settleShadow,handleShadow,scheduledShadow,type StoredClose} from "../hosted/shadow";
import {weekdayLag,watcherLag,modelRun} from "../research/phase12/compare";
import {DEMO_DAY} from "../server/cycle";
import {PHASE6_MODEL} from "../lib/phase6";
import type {Environment} from "../hosted/push";
import type {QuoteForecast} from "../lib/personal-timing";
import type {Quote} from "../server/feed";

let tape:ReturnType<typeof buildTape>|undefined;
const getTape=()=>tape??(tape=buildTape());

test("strategy policies never need tomorrow's price and honour the same confirmed horizon",()=>{
  for(let h=1;h<=5;h++)for(let week=0;week<7;week++){
    const lag=weekdayLag(week,h);assert.ok(lag>=0&&lag<=h);
    if(lag<h)assert.ok([1,2].includes((week+lag)%7));
  }
  const path=[180,180,180,180,180,180,175,160,200];
  // Same observed window, radically different futures: buy decision unchanged.
  assert.equal(watcherLag(path,6,2),0);
  assert.equal(watcherLag([...path.slice(0,7),300,500],6,2),0);
  assert.equal(watcherLag([1,1,1,1,1,1,8,9,10],6,2),2);
  assert.equal(watcherLag([1,1,1,1,1,null,8,9],6,1),0);
  const fallback=modelRun([null],1,[],{stationId:"61401545",grade:"E10"});
  assert.equal(fallback.lag,0);assert.equal(fallback.abstained,true);
});
test("actual QLD decoder normalises the bounded statewide panel and all readiness faults are exercised",async()=>{
  const t=getTape(),panel=shadowPanel(t);
  assert.equal(new Set(panel.pairs.map(p=>p.grade)).size,9);
  assert.ok(panel.sites.some(s=>s.lat>-22)&&panel.sites.some(s=>s.lat<-25));
  const batch=await decodeShadow(t,panel,79);
  assert.equal(batch.length,panel.pairs.length);
  assert.deepEqual(await decodeShadow(t,panel,79,"duplicate"),batch);
  const checks=await readinessChecks(t,panel,79);
  assert.equal(checks.length,11);assert.ok(checks.every(c=>c.passed),JSON.stringify(checks));
  const predicted=issuePredictions(t,79,batch);
  assert.ok(predicted.length>0);assert.ok(predicted.every(p=>p.grade==="E10"||p.grade==="U91"));
  assert.ok(predicted.every(p=>p.model===PHASE6_MODEL&&p.day===79&&[1,3,5].includes(p.horizon)));
  assert.equal(new Set(predicted.map(p=>[p.day,p.stationId,p.grade,p.horizon].join(":"))).size,predicted.length);
});
test("audit settles only after observed deadline; missing quote and stockout are incomplete, not hits",()=>{
  const q=(day:number,tenths:number|null):Quote=>({siteId:"61401545",grade:"E10",tenths,reportedAt:day});
  const issue={day:79,stationId:"61401545",stationName:"Freedom",grade:"E10",horizon:3,price:170,action:"WAIT" as const,model:PHASE6_MODEL};
  const close=(day:number,price:number|null,issued:StoredClose["issued"]=[])=>({day,capturedAt:day,quotes:[q(day,price)],issued,checks:[]});
  const a=close(79,1700,[issue,{...issue,action:"FILL UP"}]),b=close(80,1600),c=close(81,1600),d=close(82,1750);
  assert.deepEqual(settleShadow([a,b,c]).map(p=>p.outcome),["pending","pending"]);
  assert.deepEqual(settleShadow([a,b,c,d]).map(p=>p.outcome),["correct","incorrect"]);
  assert.deepEqual(settleShadow([a,b,d]).map(p=>p.outcome),["incomplete","incomplete"]);
  assert.deepEqual(settleShadow([a,b,close(81,null),d]).map(p=>p.outcome),["incomplete","incomplete"]);
  assert.equal(settleShadow([a,b,c,d])[0].bestLaterCpl,160);
});
test("owner-private shadow writer is bounded, same-origin and immutable; scheduled duplicate does not advance twice",async(t)=>{
  const db=new DatabaseSync(":memory:");t.after(()=>db.close());
  for(const file of readdirSync("drizzle").filter(f=>f.endsWith(".sql")).sort())db.exec(readFileSync("drizzle/"+file,"utf8"));
  const env:Environment={DEMO_VAPID_PUBLIC_KEY:"",DEMO_VAPID_PRIVATE_KEY:"",DB:{prepare(sql:string){
    const st=db.prepare(sql);return {bind(...values:SQLInputValue[]){return {first:async<T>()=>(st.get(...values) as T|undefined)??null,all:async<T>()=>({results:st.all(...values) as T[]}),run:async()=>st.run(...values)}}};
  }}};
  const tape=getTape(),origin="https://test.example",url=origin+"/api/validation";
  const get=async()=>await (await handleShadow(new Request(url),env,tape)).json();
  const post=(count:number,allowed=true)=>handleShadow(new Request(url+"?count="+count,{method:"POST",headers:{origin:allowed?origin:"https://elsewhere.example","x-fueltiming-validation":"shadow"}}),env,tape);
  assert.equal((await get()).closes,0);assert.equal((await post(7,false)).status,403);
  const first=await post(1);assert.equal(first.status,200);const data=await first.json();assert.equal(data.closes,1);assert.ok(data.audit.pending>0);
  const payload=db.prepare("SELECT payload FROM validation_closes WHERE day=?").get(DEMO_DAY)!.payload;
  const second=await post(7);assert.equal(second.status,200);assert.equal((await second.json()).closes,8);
  assert.ok((await get()).audit.correct+(await get()).audit.incorrect>0);
  assert.equal(db.prepare("SELECT payload FROM validation_closes WHERE day=?").get(DEMO_DAY)!.payload,payload);
  const clock=Date.parse("2026-12-29T01:00:00Z");
  await Promise.all([scheduledShadow(env,tape,clock),scheduledShadow(env,tape,clock)]);
  assert.equal((await get()).closes,9);
  await scheduledShadow(env,tape,clock+1000);assert.equal((await get()).closes,9);
  await scheduledShadow(env,tape,clock+3600000);assert.equal((await get()).closes,10);
  assert.equal(db.prepare("SELECT count(*) n FROM devices").get()!.n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM claims").get()!.n,0);
});
