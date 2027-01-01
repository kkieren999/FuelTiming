import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { prepareArchive, examplesFor } from '../lib/live-forecast.ts';
const archive=JSON.parse(process.argv[2].endsWith('.gz')?gunzipSync(readFileSync(process.argv[2])):readFileSync(process.argv[2]));
const empty=()=>Array(16).fill(0);
const add=(a,e)=>{a[0]++; for(let i=0;i<5;i++){a[1+i]+=Number(e.rises[i]);a[6+i]+=Number(e.savings[i]);a[11+i]+=e.deltas[i];}};
const round=a=>a.map((n,i)=>i>=11?Math.round(n*10)/10:n);
const seed={through:archive.end,grades:{}};
for(const grade of ['E10','U91']){
 const a=prepareArchive(archive,grade), stations={}, bins={};
 for(const [id,s] of a.stations){
  const ex=examplesFor(a,id).filter(e=>e.day>=a.length-365);
  if(ex.length<30)continue;
  const stat=empty();
  for(const e of ex){
   const bin=(e.feature[0]<=.5?0:e.feature[0]<=2?1:2)+3*(e.feature[2]>=2?1:0);
   add(stat,e);add(bins[bin]??=empty(),e);
  }
  stations[id]=[s.lat,s.lng,...round(stat)];
 }
 seed.grades[grade]={stations,bins:Object.fromEntries(Object.entries(bins).map(([b,a])=>[b,round(a)])),minCoverage:a.minCoverage};
}
writeFileSync(process.argv[3], '// Generated from the historical CC BY archive only. No live records.\nexport default '+JSON.stringify(seed)+';\n');
