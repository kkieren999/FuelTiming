// A new, predeclared counterfactual close-only panel, not historical evidence.
// Retain the original warm-up; change cadence and introduce staggered pulses.
import { loadCatalogue } from "../../server/catalogue";
import { inBrisbane } from "../../server/signals";
import { syntheticClose } from "../../server/cycle";
const first=-365,start=112,last=201;
const sites=loadCatalogue().filter(inBrisbane).sort((a,b)=>a.id.localeCompare(b.id));
const grades=["E10","U91"] as const;
const prices=grades.map(g=>Array.from({length:last-first+1},(_,i)=>{
 const d=first+i;
 return sites.map((s,j)=>{
  if(!s.fuels.includes(g))return null;
  if(d<start)return syntheticClose(s.id,g,d);
  const t=d-start;
  const warped=t<45?112+Math.floor(t*1.25):168+Math.floor((t-45)*.75);
  const p=syntheticClose(s.id,g,warped);
  if(p==null)return null;
  const group=j%5;
  const surge=(t>=12+group&&t<17+group?80:0)+(t>=62+group&&t<67+group?120:0);
  const relief=t>=32+group&&t<38+group?-60:0;
  return Math.max(900,p+surge+relief);
 });
}));
console.log(JSON.stringify({first,start,last,length:last-start+1,sites,grades,prices}));
