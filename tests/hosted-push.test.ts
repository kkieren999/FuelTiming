import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test } from "node:test";
import { generateVAPIDKeys } from "web-push";
import { handlePush } from "../hosted/push";
import { buildTape } from "../hosted/tape";

// Exercise the deployed SQL against the checked-in migrations, entirely in memory.
function database(db: DatabaseSync) {
  for (const file of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync("drizzle/" + file, "utf8"));
  }
  return {
    prepare(sql: string) {
      const statement = db.prepare(sql);
      const bind = (...values: SQLInputValue[]) => ({
        first: async <T>() => (statement.get(...values) as T | undefined) ?? null,
        all: async <T>() => ({results:statement.all(...values) as T[]}),
        run: async () => statement.run(...values),
      });
      return { bind, ...bind() };
    },
  };
}

test("hosted demo sends once on signup, throttles tests and cancels a queued test on removal", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 201 }));
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const keys = generateVAPIDKeys();
  const env = {
    DB: database(db),
    DEMO_VAPID_PUBLIC_KEY: keys.publicKey,
    DEMO_VAPID_PRIVATE_KEY: keys.privateKey,
  };
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/offline-test",
    keys: { auth: randomBytes(16).toString("base64url"), p256dh: generateVAPIDKeys().publicKey },
  };
  const preference = { station: "61401545", grade: "E10", watch: false, background:true,horizon:3 };
  const tape = buildTape();
  const checkedAt = Date.UTC(2026, 0, 1);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: checkedAt });
  const tasks: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(task: Promise<unknown>) {
      tasks.push(task);
    },
  };
  const drain = () => Promise.all(tasks.splice(0));
  const origin = "https://demo.example";
  const url = origin + "/api/push";
  const handle = (request: Request) => handlePush(request, env, ctx, tape, 0, checkedAt);
  const post = (action: string) =>
    handle(
      new Request(url, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
          action,
          subscription,
          preference: action === "save" ? preference : undefined,
        }),
      }),
    );

  const config = await (await handle(new Request(url))).json();
  assert.deepEqual(config, { publicKey: keys.publicKey });
  preference.grade = "Diesel";
  assert.equal((await post("save")).status, 409);
  preference.grade = "U91";
  preference.station = "61451732"; // Mount Isa has U91 but no Brisbane forecast.
  assert.equal((await post("save")).status, 409);
  preference.grade = "E10";
  preference.station = "61401545";
  assert.equal((await post("save")).status, 200);
  assert.ok(tasks.length > 0);
  await drain();
  assert.equal(fetch.mock.callCount(), 1);
  const status = await (await post("status")).json();
  assert.equal(status.preference.station, preference.station);
  await drain();
  assert.equal(fetch.mock.callCount(), 1);

  assert.deepEqual(await (await post("test")).json(), { result: "accepted" });
  await drain();
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal((await post("delay")).status, 429);
  t.mock.timers.tick(31_000);
  assert.equal((await post("delay")).status, 202);
  t.mock.timers.tick(10_000);
  await drain();
  assert.equal(fetch.mock.callCount(), 3);

  t.mock.timers.tick(20_000);
  assert.equal((await post("delay")).status, 202);
  assert.ok(tasks.length > 0);
  assert.equal((await post("remove")).status, 200);
  t.mock.timers.tick(30_000);
  await drain();
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal((await (await post("status")).json()).preference, null);
});

test("unattended smart checks use encrypted opt-in, actual model transitions, concurrent claims, expiry and removal",async t=>{
  const {handleBackground,readDevice,unseal,runBackground}=await import("../hosted/smart-push");
  const fetch=t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:201}));
  const db=new DatabaseSync(":memory:");t.after(()=>db.close());
  const keys=generateVAPIDKeys(),env={DB:database(db),DEMO_VAPID_PUBLIC_KEY:keys.publicKey,DEMO_VAPID_PRIVATE_KEY:keys.privateKey};
  const subscription={endpoint:"https://fcm.googleapis.com/fcm/send/background-fixture",
    keys:{auth:randomBytes(16).toString("base64url"),p256dh:generateVAPIDKeys().publicKey}};
  const tape=buildTape(),start=Date.UTC(2026,11,24);
  t.mock.timers.enable({apis:["Date","setTimeout"],now:start});
  const tasks:Promise<unknown>[]=[];
  const ctx={waitUntil(p:Promise<unknown>){tasks.push(p)}};
  const drain=()=>Promise.all(tasks.splice(0));
  const origin="https://demo.example",url=origin+"/api/push";
  const post=(action:string,preference?:object,extra?:object)=>handlePush(new Request(url,{method:"POST",headers:{origin,"content-type":"application/json"},
    body:JSON.stringify({action,subscription,preference,...extra})}),env,ctx,tape,0,start);
  const job=(method="POST",marker=true)=>handleBackground(new Request(origin+"/api/push/background",{method,headers:marker?{"x-fueltiming-job":"phase10"}:{}}),env,tape);
  assert.equal((await job("POST",false)).status,403);
  const preference={station:"61401545",grade:"E10",watch:true,horizon:3};
  assert.equal((await post("save",preference)).status,200); // old UI did not consent to persistence
  await drain();assert.equal(fetch.mock.callCount(),0);
  assert.equal(db.prepare("SELECT sealed FROM devices").get()!.sealed,null);
  assert.equal((await post("save",{...preference,background:true})).status,200);
  await drain();assert.equal(fetch.mock.callCount(),1);
  const row=db.prepare("SELECT * FROM devices").get()!;
  assert.ok(typeof row.sealed==="string");
  assert.doesNotMatch(String(row.sealed),/background-fixture/);
  assert.deepEqual((await unseal(keys.privateKey,String(row.device),String(row.sealed)))?.subscription,subscription);
  assert.equal(await unseal(keys.privateKey,"other-device",String(row.sealed)),null);
  assert.equal(await unseal(generateVAPIDKeys().privateKey,String(row.device),String(row.sealed)),null);
  // No browser requests or service worker activity from here: only server jobs.
  t.mock.timers.tick(300_000);
  await job();assert.equal(fetch.mock.callCount(),1); // consecutive FILL, no spam
  t.mock.timers.tick(300_000);
  await Promise.all([job(),job()]);assert.equal(fetch.mock.callCount(),2); // model turns to WATCH, one claim
  const check=await (await job("GET")).json();
  assert.equal(check.lastRun.checked_at,start+600_000);
  t.mock.timers.tick(300_000);await job();assert.equal(fetch.mock.callCount(),2);
  // Smart test is actual model evaluation, queued separately from the job.
  assert.equal((await post("smart-delay")).status,202);
  t.mock.timers.tick(10_000);await drain();assert.equal(fetch.mock.callCount(),3);
  t.mock.timers.tick(24*60*60*1000);await runBackground(env,tape);
  assert.equal(db.prepare("SELECT sealed FROM devices").get()!.sealed,null);
  assert.equal(fetch.mock.callCount(),3);
  assert.equal((await post("smart-delay")).status,409);
  assert.equal((await post("remove")).status,200);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM devices").get()!.n,0);
});

test("explicit timing plan is encrypted, range clear cancels delayed test, gone endpoint deletes opt-in",async t=>{
  const {unseal,runBackground}=await import("../hosted/smart-push");
  const network=t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:410}));
  const db=new DatabaseSync(":memory:");t.after(()=>db.close());
  const keys=generateVAPIDKeys(),env={DB:database(db),DEMO_VAPID_PUBLIC_KEY:keys.publicKey,DEMO_VAPID_PRIVATE_KEY:keys.privateKey};
  const subscription={endpoint:"https://fcm.googleapis.com/fcm/send/plan-fixture",
    keys:{auth:randomBytes(16).toString("base64url"),p256dh:generateVAPIDKeys().publicKey}};
  const tape=buildTape(),start=Date.UTC(2026,11,24),at=new Date(start).toISOString();
  t.mock.timers.enable({apis:["Date","setTimeout"],now:start});
  const tasks:Promise<unknown>[]=[],ctx={waitUntil(p:Promise<unknown>){tasks.push(p)}};
  const drain=()=>Promise.all(tasks.splice(0));
  const origin="https://demo.example";
  const post=(action:string,preference?:object,extra?:object)=>handlePush(new Request(origin+"/api/push",{method:"POST",headers:{origin,"content-type":"application/json"},
    body:JSON.stringify({action,subscription,preference,...extra})}),env,ctx,tape,0,start);
  // Liberty's initial forecast is WATCH; default push is FILL only.
  const preference={station:"61477691",grade:"E10",watch:false,horizon:3,background:true,
    plan:{confirmation:{vehicleId:"my-car",confirmedAt:at,maxSafeWaitDays:3},fillTimes:[]}};
  assert.equal((await post("save",preference)).status,200);await drain();
  const row=db.prepare("SELECT * FROM devices").get()!;
  assert.equal(row.plan_id,at);
  assert.ok((await unseal(keys.privateKey,String(row.device),String(row.sealed)))?.plan?.session);
  assert.equal(network.mock.callCount(),0);
  assert.equal((await post("smart-delay")).status,202);
  const cleared=await (await post("status",undefined,{planId:null})).json();
  assert.equal(cleared.preference.planId,null);
  t.mock.timers.tick(10_000);await drain();
  assert.equal(network.mock.callCount(),0);
  const fresh=db.prepare("SELECT * FROM devices").get()!;
  assert.equal((await unseal(keys.privateKey,String(fresh.device),String(fresh.sealed)))?.plan,null);
  // A new explicit opt-in at a fill-up opportunity may receive 410 from the
  // push provider; unusable endpoint must not persist or retry.
  assert.equal((await post("save",{station:"61401545",grade:"E10",watch:false,background:true,horizon:3})).status,200);
  await drain();assert.equal(network.mock.callCount(),1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM devices").get()!.n,0);
  await runBackground(env,tape);assert.equal(network.mock.callCount(),1);
});
