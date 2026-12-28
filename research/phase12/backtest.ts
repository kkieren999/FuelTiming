import {writeFileSync} from "node:fs";
import {compareStrategies} from "./compare";
const report=compareStrategies();
const overall=report.slices.find(s=>s.key==="all")!;
console.log(JSON.stringify({model:report.model,scope:report.scope,overall},null,2));
const target=process.argv[2];if(target)writeFileSync(target,JSON.stringify(report,null,2)+"\n");
