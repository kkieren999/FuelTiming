// Phase 13 is a conservative, shadow-only overlay. It cannot originate Wait.
import { PHASE6_MODEL, type Phase6Forecast } from "./phase6";
export const RISK_POLICIES=["baseline","hike","value","cheap","combined"] as const;
export type RiskPolicy=typeof RISK_POLICIES[number];
export type RiskContext={
 forecast:Phase6Forecast|undefined; stationId:string; grade:string; day:number; tenths:number;
 /** Contiguous daily close slots, ending at the decision close; null denotes missing. */
 history:(number|null)[]; horizon:number; litres:number; minimumDollars:number;
 /** Incremental advantage over a recurring offer, expiring before next close. */
 expiringEdgeCpl?:number;
};
export type RiskEvidence={headroomCpl:number|null;headroomDollars:number|null;rise:number;saving:number;cheap:boolean;edgeDollars:number};
export type RiskResult={action:string;reason:string;evidence:RiskEvidence|null};
export function riskAdjusted(action:string,policy:RiskPolicy,c:RiskContext):RiskResult{
 const unchanged=(reason:string,evidence:RiskEvidence|null=null)=>({action,reason,evidence});
 const f=c.forecast,h=c.horizon;
 if(!f||f.model!==PHASE6_MODEL||f.stationId!==c.stationId||f.grade!==c.grade||f.day!==c.day||f.tenths!==c.tenths||
  !Number.isFinite(c.tenths)||c.tenths<=0||!Number.isInteger(h)||h<1||h>5||
  !Number.isFinite(c.litres)||c.litres<5||c.litres>100||!Number.isFinite(c.minimumDollars)||c.minimumDollars<0||c.minimumDollars>20||
  ![f.riseProbability,f.savingProbability].every(a=>a.length===5&&a.every((v,i)=>Number.isFinite(v)&&v>=0&&v<=1&&(!i||v>=a[i-1]))))
  return unchanged("Matched model evidence unavailable");
 const recent=c.history.slice(-60),observed=recent.filter((p):p is number=>p!==null&&Number.isFinite(p)&&p>0);
 const low=recent.at(-1)===c.tenths&&observed.length>=30&&observed.length>=recent.length*.8?Math.min(...observed):null;
 const headroomCpl=low===null?null:Math.max(0,(c.tenths-low)/10);
 const evidence={headroomCpl,headroomDollars:headroomCpl===null?null:headroomCpl*c.litres/100,
  rise:f.riseProbability[0],saving:f.savingProbability[h-1],cheap:f.consistentlyCheap,
  edgeDollars:Math.max(0,Number.isFinite(c.expiringEdgeCpl)?Math.min(c.expiringEdgeCpl!,25):0)*c.litres/100};
 if(action!=="WAIT"||policy==="baseline")return unchanged("Existing advice retained",evidence);
 const stop=(reason:string)=>({action:"FILL UP",reason,evidence});
 if((policy==="hike"||policy==="combined")&&evidence.rise>=.15)
  return stop("Elevated next-close price-rise signal");
 if((policy==="value"||policy==="combined")&&evidence.headroomDollars!==null&&
  evidence.headroomDollars<c.minimumDollars&&evidence.saving<.5)
  return stop("Small observed saving headroom and weak saving signal");
 if((policy==="cheap"||policy==="combined")&&evidence.cheap&&
  (evidence.rise>=.08||(headroomCpl!==null&&headroomCpl<=2&&evidence.saving<.45)))
  return stop("Protect the price at a consistently cheap station");
 if(policy==="combined"&&evidence.edgeDollars>0&&evidence.edgeDollars>=c.minimumDollars&&
  evidence.headroomDollars!==null&&evidence.edgeDollars>=evidence.headroomDollars&&evidence.saving<.5)
  return stop("Protect an expiring one-use offer");
 return unchanged("No risk override triggered",evidence);
}
