// New untouched scenario family: prolonged slow decline, intermittent price
// plateaus and staggered resets. Fixed schedule, independent of model output.
import { loadCatalogue } from "../../server/catalogue";
import { inBrisbane } from "../../server/signals";
import { syntheticClose } from "../../server/cycle";
const first=-365,start=202,last=301;
const sites=loadCatalogue().filter(inBrisbane).sort((a,b)=>a.id.localeCompare(b.id));
const grades=["E10","U91"] as const;
const prices=grades.map(g=>Array.from({length:last-first+1},(_,i)=>{
 const d=first+i;
 return sites.map((s,j)=>{
  if(!s.fuels.includes(g))return null;
  if(d<112)return syntheticClose(s.id,g,d);
  if(d<start){
   const t=d-112,warped=t<45?112+Math.floor(t*1.25):168+Math.floor((t-45)*.75);
   const p=syntheticClose(s.id,g,warped);if(p==null)return null;
   const group=j%5;
   return Math.max(900,p+(t>=12+group&&t<17+group?80:0)+(t>=62+group&&t<67+group?120:0)+(t>=32+group&&t<38+group?-60:0));
  }
  const t=d-start,group=j%7;
  // First 50 closes at roughly half speed, then alternating pause and decline.
  const warped=t<50?202+Math.floor(t*.48):226+Math.floor((t-50)/10)*6+Math.max(0,(t-50)%10-4);
  const p=syntheticClose(s.id,g,warped);if(p==null)return null;
  const pulse=t>=27+group&&t<35+group?100:0;
  const second=t>=78+group&&t<83+group?140:0;
  const cut=t>=56+group&&t<62+group?-40:0;
  const outage=(j%29===0&&t>=45+group&&t<49+group);
  return outage?null:Math.max(900,p+pulse+second+cut);
 });
}));
console.log(JSON.stringify({first,start,last,length:last-start+1,sites,grades,prices}));
