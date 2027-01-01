import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { prepareArchive, examplesFor } from '../lib/live-forecast.ts';
const path=process.argv[2]||'data/brisbane.json.gz', dir=process.argv[3]||'cloudflare-live';
const archive=JSON.parse(path.endsWith('.gz')?gunzipSync(readFileSync(path)):readFileSync(path));
const result={};
for(const grade of ['E10','U91']){
 const a=prepareArchive(archive,grade);
 const eligible=[...a.stations].map(([id,s])=>{
  const ex=examplesFor(a,id).filter(e=>e.day>=a.length-365);
  return {id,lat:s.lat,offset:ex.reduce((sum,e)=>sum+e.feature[0],0)/ex.length,ex};
 }).filter(x=>x.ex.length>=260).sort((a,b)=>a.offset-b.offset||a.id.localeCompare(b.id));
 // Fixed panel: 2 geographically dispersed stations in each historic
 // relative-price quartile; no live outcomes are used in the selection.
 const panel={};
 for(let k=0;k<4;k++){
  const part=eligible.slice(Math.floor(eligible.length*k/4),Math.floor(eligible.length*(k+1)/4)).sort((a,b)=>a.lat-b.lat||a.id.localeCompare(b.id));
  for(const x of [part[Math.floor(part.length*.2)],part[Math.floor(part.length*.8)]])if(x)
   panel[x.id]=x.ex.map(e=>[e.day,...e.feature,...e.deltas.map(d=>Math.round(d*10))]);
 }
 if(Object.keys(panel).length!==8)throw Error('Expected 8 historical comparison stations per grade');
 const data={start:archive.start,end:archive.end,cohort:[...a.stations.keys()],minCoverage:a.minCoverage,panel};
 result[grade]=gzipSync(JSON.stringify(data),{level:9}).toString('base64');
}
mkdirSync(dir,{recursive:true});
writeFileSync(join(dir,'performance-seed.mjs'),'// Generated from the CC BY historical archive only.\nexport default '+JSON.stringify(result)+';\n');
writeFileSync(join(dir,'performance-original.mjs'),'// Generated from lib/live-forecast.ts using Node stripTypeScriptTypes.\n'+stripTypeScriptTypes(readFileSync('lib/live-forecast.ts','utf8'),{mode:'strip'}));
