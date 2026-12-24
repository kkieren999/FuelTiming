// Only a matched synthetic close is eligible. The frozen model is exploratory,
// not an independently validated live price service.
export const PHASE6_MODEL = "phase6-short-frozen-2026-11-30" as const;
export type Phase6Forecast = {
  model: typeof PHASE6_MODEL;
  stationId: string;
  grade: "E10" | "U91";
  day: number;
  tenths: number;
  consistentlyCheap: boolean;
  waitCostCpl: number[];
  phase4BuyNow: boolean[];
  riseProbability: number[];
  savingProbability: number[];
};
export type Phase6Replay = {
  model: typeof PHASE6_MODEL;
  grade: "E10" | "U91";
  firstDay: number;
  length: number;
  rows: Record<string,string>;
};
export function phase6At(replay: Phase6Replay | undefined, stationId: string, day: number, tenths: number|null): Phase6Forecast | undefined {
  if (!replay || replay.model!==PHASE6_MODEL || tenths==null || !Number.isInteger(day)) return;
  const index=day-replay.firstDay, row=replay.rows[stationId];
  if(index<0 || index>=replay.length || !row)return;
  const bytes=Uint8Array.from(atob(row),s=>s.charCodeAt(0));
  if(bytes.byteLength!==64*replay.length)return;
  const v=new DataView(bytes.buffer,index*64,64);
  if(v.getUint16(0,true)!==tenths || tenths<=0)return;
  const read=(start:number)=>Array.from({length:5},(_,h)=>v.getFloat32(start+4*h,true));
  const waitCostCpl=read(4),riseProbability=read(24),savingProbability=read(44);
  if(!waitCostCpl.every(Number.isFinite)||![riseProbability,savingProbability].every(a=>a.every((x,i)=>Number.isFinite(x)&&x>=0&&x<=1&&(i===0||x>=a[i-1]))))return;
  const cheap=v.getUint8(2),mask=v.getUint8(3);
  if(cheap>1||mask>31)return;
  return {model:PHASE6_MODEL,stationId,grade:replay.grade,day,tenths,consistentlyCheap:cheap===1,
    waitCostCpl,phase4BuyNow:Array.from({length:5},(_,h)=>(mask&(1<<h))!==0),riseProbability,savingProbability};
}
