import type { Grade } from "../lib/types";
import type { Payload } from "../server/push-types";
import type { Tape } from "./board";
import { parseSubscription, send } from "./transport";
import { inBrisbane } from "../server/signals";
import { parsePlan, validAlertHorizon, DEFAULT_ALERT_HORIZON } from "../lib/smart-alert";
import { checkDevice, keysFor, MONITOR_MS, DEMO_STEP, quoteAt, readDevice, seal, smartTest, sql, unseal } from "./smart-push";

type Value=string|number|null;
export type Database = {
  prepare(query: string): {
    bind(...params: Value[]): {
      first<T>(): Promise<T | null>;
      all<T>(): Promise<{results:T[]}>;
      run(): Promise<unknown>;
    };
  };
};
export type Environment = {
  DB: Database;
  PLATEAPI_KEY?: string;
  DEMO_VAPID_PUBLIC_KEY: string;
  DEMO_VAPID_PRIVATE_KEY: string;
};
export type Context = { waitUntil(task: Promise<unknown>): void };

function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}
async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader || request.headers.get("content-type")?.split(";")[0] !== "application/json")return null;
  const data = new Uint8Array(8192);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(new TextDecoder().decode(data.subarray(0, offset)));
      if (value.length + offset > data.length) { await reader.cancel(); return null; }
      data.set(value, offset); offset += value.length;
    }
  } catch { return null; }
}

export async function handlePush(request:Request,env:Environment,ctx:Context,tape:Tape,index:number,checkedAt:number) {
  const keys=keysFor(env);
  if(!env.DB||!keys.publicKey||!keys.privateKey)return json({error:"configuration"},503);
  if(request.method==="GET")return json({publicKey:keys.publicKey});
  if(request.method!=="POST")return json({error:"method"},405);
  const origin=request.headers.get("origin");
  if(!origin||origin!==new URL(request.url).origin||(request.headers.get("sec-fetch-site")??"same-origin")!=="same-origin")
    return json({error:"forbidden"},403);
  const body=await readBody(request),sub=await parseSubscription(body?.subscription);
  if(!sub)return json({error:"subscription"},400);
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(sub)));
  const device=btoa(String.fromCharCode(...new Uint8Array(digest)));
  const read=()=>readDevice(env,device);
  const {action}=body,now=Date.now();
  if(action==="remove"){
    await sql(env,"DELETE FROM devices WHERE device=?",device).run();
    return json({preference:null});
  }
  if(action==="save"){
    const {station,grade,watch,background,horizon,plan:rawPlan}=body.preference??{};
    const slot=tape.sites.findIndex(s=>s.id===station);
    if((grade!=="E10"&&grade!=="U91")||typeof watch!=="boolean"||slot<0||!inBrisbane(tape.sites[slot])||
      !tape[grade as Grade].offered.includes(slot)|| (background===true&&!validAlertHorizon(horizon)))
      return json({error:"selection"},409);
    // The old client may still be cached. Only the new, explicit opt-in
    // can store a full encrypted subscription for unattended monitoring.
    const demoStart=checkedAt-index*DEMO_STEP;
    const plan=rawPlan&&background===true?parsePlan(rawPlan,station,grade,now):null;
    if(rawPlan&&!plan)return json({error:"timing-check"},409);
    if(plan?.session){
      const f=quoteAt(tape,station,grade,demoStart,now);
      if(!f?.quote||plan.session.simulationEpochMs!==f.checkedAt-f.day*DEMO_STEP||
        plan.session.simulationLastDay!>f.day)return json({error:"timing-replay"},409);
    }
    const sealed=background===true?await seal(keys.privateKey,device,{subscription:sub,plan}):null;
    // Explicit re-enable is required after expiration; no hidden auto-renew.
    await sql(env,`INSERT INTO devices(device,station,grade,watch,revision,sealed,monitor_until,demo_start,horizon,plan_id)
      VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(device) DO UPDATE SET station=excluded.station,grade=excluded.grade,watch=excluded.watch,
      revision=excluded.revision,sealed=excluded.sealed,monitor_until=excluded.monitor_until,demo_start=excluded.demo_start,
      horizon=excluded.horizon,plan_id=excluded.plan_id,last_state=NULL,last_checked=NULL`,
      device,station,grade,Number(watch),crypto.randomUUID(),sealed,sealed?now+MONITOR_MS:null,
      sealed?demoStart:null,sealed?horizon:null,plan?.confirmation.confirmedAt??null).run();
  }
  let row=await read();
  if(!row)return action==="status"?json({preference:null}):json({result:"missing"},404);
  // A user's current range may change, fuel-up may be logged, or the browser
  // may reload. An explicit mismatch revokes the one-off shared timing plan.
  // Old clients omit planId and cannot unintentionally modify a new plan.
  if(action==="status"&&Object.hasOwn(body,"planId")&&row.plan_id&&body.planId!==row.plan_id){
    const envelope=await unseal(keys.privateKey,device,row.sealed);
    if(envelope)await sql(env,"UPDATE devices SET sealed=?,plan_id=NULL,revision=? WHERE device=? AND revision=?",
      await seal(keys.privateKey,device,{subscription:envelope.subscription,plan:null}),crypto.randomUUID(),device,row.revision).run();
    else await sql(env,"UPDATE devices SET sealed=NULL,plan_id=NULL,revision=? WHERE device=? AND revision=?",
      crypto.randomUUID(),device,row.revision).run();
    row=await read();
    if(!row)return json({preference:null});
  }
  if(row.sealed&&row.monitor_until!==null&&row.monitor_until<=now){
    await sql(env,"UPDATE devices SET sealed=NULL,plan_id=NULL WHERE device=? AND revision=?",device,row.revision).run();
    row=await read();
    if(!row)return json({preference:null});
  }
  const name=tape.sites.find(s=>s.id===row!.station)?.name;
  if(!name)return json({result:"missing"},404);
  const saved=row;
  const active=!!saved.sealed&&saved.monitor_until!==null&&saved.monitor_until>now;
  if(action==="test"||action==="delay"||action==="smart-delay"){
    if(action==="smart-delay"&&!active)return json({result:"missing"},409);
    const allowed=await sql(env,`UPDATE devices SET test_at=? WHERE device=? AND revision=?
      AND (test_at IS NULL OR test_at<=?) RETURNING device`,now,device,saved.revision,now-30_000).first();
    if(!allowed)return json({result:"limited"},429);
    const test=async()=>{
      if((await read())?.revision!==saved.revision)return false;
      if(action==="smart-delay")return smartTest(env,tape,saved);
      const payload:Payload={station:saved.station,grade:saved.grade,title:"FuelTiming Demo · Test",tag:"test",
        body:`${name} · ${saved.grade}. This is a test notification.`};
      const code=await send(sub,payload,30,keys);
      if(code===404||code===410)await sql(env,"DELETE FROM devices WHERE device=? AND revision=?",device,saved.revision).run();
      return code>=200&&code<300;
    };
    if(action!=="test"){
      ctx.waitUntil(new Promise<void>(resolve=>setTimeout(resolve,10_000)).then(test).catch(()=>false));
      return json({result:"queued"},202);
    }
    return (await test())?json({result:"accepted"}):json({result:"failed"},502);
  }
  if(action!=="status"&&action!=="save")return json({error:"invalid"},400);
  // Foreground and background use the SAME market policy, saved optional
  // range and freshness rules, with a single durable delivery claim.
  if(active)ctx.waitUntil(checkDevice(env,tape,saved,now).catch(()=>"failed"));
  const backgroundStatus=await sql(env,"SELECT checked_at FROM background_status WHERE id=1").first<{checked_at:number}>();
  return json({preference:{station:saved.station,grade:saved.grade,watch:!!saved.watch,name,
    background:active,monitorUntil:saved.monitor_until,horizon:saved.horizon??DEFAULT_ALERT_HORIZON,
    planId:saved.plan_id,lastChecked:saved.last_checked,lastAlert:saved.last_alert,lastAlertKind:saved.last_alert_kind,
    backgroundCheckedAt:backgroundStatus?.checked_at??null}});
}
