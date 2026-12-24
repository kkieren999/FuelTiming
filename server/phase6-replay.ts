import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { PHASE6_MODEL, phase6At, type Phase6Replay } from "../lib/phase6";
import { loadCatalogue } from "./catalogue";
import { cyclePrice, DEMO_DAY } from "./cycle";
import { inBrisbane } from "./signals";
import { CYCLE_DAYS } from "../hosted/board";

const MODEL_HASH="40b7ee2737e1e98c2ecf2d2bac530b151ad9891af3ec4d73dcd8f8587cb3f466";
const PHASE4_HASH="75d3d1b3c03148aee6775c6a03db81eb91ab4e173fc1f573d5cddbd10b3270bd";
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const cache:Partial<Record<"E10"|"U91",Phase6Replay>>={};

export function loadPhase6Replay(grade:"E10"|"U91"):Phase6Replay {
  const cached=cache[grade];
  if(cached)return cached;
  if(sha("research/phase6/results/short-shadow.json.gz")!==MODEL_HASH ||
    sha("research/phase4/results/regime-shadow.json")!==PHASE4_HASH)throw Error("Frozen model changed");
  const buf=gunzipSync(readFileSync("data/phase6-demo-"+grade+".bin.gz"));
  const split=buf.indexOf(10);
  const header=JSON.parse(buf.subarray(0,split).toString("utf8"));
  const expected=loadCatalogue().filter(s=>inBrisbane(s)&&s.fuels.includes(grade)).map(s=>s.id).sort((a,b)=>a.localeCompare(b));
  if(header.model!==PHASE6_MODEL||header.grade!==grade||header.firstDay!==DEMO_DAY||header.length!==CYCLE_DAYS||
    header.recordBytes!==64||header.modelSha256!==MODEL_HASH||header.phase4Sha256!==PHASE4_HASH||
    JSON.stringify(header.sites)!==JSON.stringify(expected)||buf.length-split-1!==expected.length*CYCLE_DAYS*64)
    throw Error("Phase 6 replay does not match simulator/model");
  const replay:Phase6Replay={model:PHASE6_MODEL,grade,firstDay:DEMO_DAY,length:CYCLE_DAYS,rows:{}};
  const len=CYCLE_DAYS*64;
  for(const [i,id] of expected.entries()){
    replay.rows[id]=buf.subarray(split+1+i*len,split+1+(i+1)*len).toString("base64");
    for(let j=0;j<CYCLE_DAYS;j++){
      const day=DEMO_DAY+j,price=cyclePrice(id,grade,day);
      const packed=buf.readUInt16LE(split+1+i*len+j*64);
      if(packed!==0&&packed!==price)throw Error("Phase 6 replay price mismatch");
      if(packed!==0&&!phase6At(replay,id,day,price))throw Error("Phase 6 replay invalid output");
      if(price===null&&packed!==0)throw Error("Phase 6 replay stock-out mismatch");
    }
  }
  return cache[grade]=replay;
}
