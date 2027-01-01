import { publicLive, uiPath, pricesPath } from "./public-deployment";
import { defaultStation, type Board, type Filters, type PriceRow } from "./board";
import type { Preferences } from "./demo-preferences";
import type { Fuel } from "./fuels";

export type DashboardStation=Pick<PriceRow,"id"|"name"|"brand"|"address">;
export function stationIdentity(site:DashboardStation):DashboardStation {
  const {id,name,brand,address}=site;
  return {id,name,brand,address};
}

// Metadata only. Never display another station's logo (or carry over its prices).
export function dashboardStation(id:string|null,boards:readonly (Board|null|undefined)[],remembered?:DashboardStation|null):DashboardStation|null {
  if(!id)return null;
  for(const board of boards){
    const site=board?.selected?.id===id?board.selected:board?.sites?.find(s=>s.id===id);
    if(site)return stationIdentity(site);
  }
  return remembered?.id===id?remembered:null;
}

// An explicit station selection saves a favourite; changing fuel alone must
// not turn a notification/deep-link preview into a new favourite.
export function dashboardPreferencePatch(grade:Fuel,chosen?:DashboardStation):Partial<Preferences> {
  return chosen?{grade,primary:chosen.id}:{grade};
}
export function dashboardFilters(current:Filters|null,grade:Fuel,chosen?:DashboardStation):Filters|null {
  if(!current)return null;
  const station=chosen?.id??current.station;
  return current.grade===grade&&current.station===station?current:{...current,grade,station};
}
export function dashboardStationSearchUrl(query:string,grade:Fuel,stationId?:string|null):string|null {
  const q=query.trim();
  if(q.length<2||q.length>80)return null;
  return pricesPath(new URLSearchParams({q,grade,station:stationId??defaultStation,sort:"distance",radius:"5"}));
}
