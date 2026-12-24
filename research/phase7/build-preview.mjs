import {readFileSync,writeFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
const dir=new URL("./",import.meta.url);
const read=name=>readFileSync(new URL(name,dir),"utf8");
const strip=src=>stripTypeScriptTypes(src,{mode:"strip"}).replace(/^export\s+/gm,"");
const score="const scoreEngine=(()=>{"+strip(read("../phase6/scorecard.ts"))+"\nreturn {estimateCadence,timingHorizon,timingResult,scorecard,recordFill,deleteFill};})();";
const personal="const personalEngine=(()=>{const {estimateCadence,timingHorizon,timingResult,scorecard}=scoreEngine;\n"+strip(read("personalized.ts")).replace(/^import\s+.*from\s+["']\.\.\/phase6\/scorecard\.ts["'];?\s*$/gm,"")+"\nreturn {recommend,personalScore,policyLimits};})();";
const html=read("preview.template.html").replace("/*__ENGINE__*/",score).replace("/*__PERSONAL__*/",personal).replace("/*__DATA__*/",JSON.stringify(JSON.parse(read("results/demo-cases.json"))));
writeFileSync(new URL("preview.html",dir),html);
