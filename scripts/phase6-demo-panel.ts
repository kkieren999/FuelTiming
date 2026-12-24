// Generate only the synthetic input panel; no model training or forward labels.
import { loadCatalogue } from "../server/catalogue";
import { inBrisbane } from "../server/signals";
import { DEMO_DAY, syntheticClose, cyclePrice } from "../server/cycle";
import { CYCLE_DAYS } from "../hosted/board";
const first = -365, last = DEMO_DAY + CYCLE_DAYS - 1;
const sites = loadCatalogue().filter(inBrisbane).sort((a,b)=>a.id.localeCompare(b.id));
const grades = ["E10", "U91"] as const;
const days = Array.from({length:last-first+1},(_,i)=>first+i);
const prices = grades.map(g=>days.map(d=>sites.map(s=>{
  if(!s.fuels.includes(g))return null;
  const p=syntheticClose(s.id,g,d);
  if(d>=0&&p!==cyclePrice(s.id,g,d))throw Error("Demo quote changed");
  return p;
})));
console.log(JSON.stringify({first,last,start:DEMO_DAY,length:CYCLE_DAYS,grades,sites,prices}));
