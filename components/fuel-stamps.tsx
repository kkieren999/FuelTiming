import { Fuel, Plus } from "lucide-react";
import type { FuelCardMonth } from "../lib/dashboard-personal";

export function MonthlyFuelStamps({month,loaded,sample,onAdd}:{
  month:FuelCardMonth;loaded:boolean;sample:boolean;onAdd:()=>void;
}) {
  return <div className="ft-fuel-stamps" role="group" aria-label={month.label+" · "+month.fills.length+" fuel-ups"}>
    {month.fills.map(fill=><span key={fill.id} className="ft-fuel-stamp" aria-hidden="true"><Fuel size={21}/></span>)}
    <button type="button" className="ft-fuel-add-stamp" aria-label={sample?"Add sample fuel-up":"Add fuel-up"}
      title={sample?"Add sample fuel-up":"Add fuel-up"} disabled={!loaded} onClick={onAdd}>
      <Plus size={24} aria-hidden="true"/>
    </button>
  </div>;
}
