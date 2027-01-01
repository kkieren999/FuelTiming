import { useEffect, useMemo, useState } from "react";
import type { Board } from "../lib/board";
import { publicLive, uiPath } from "../lib/public-deployment";
import { ADAPTIVE_MODEL, combinedDailyHistory, prepareArchive, predictLive, type Archive } from "../lib/live-forecast";

/** The archive is already published as part of Historical replay. Fetch it once;
 * calculations stay on the device and never send vehicle details to the API. */
export function useLiveForecast(board: Board|null): Board|null {
  const [archive, setArchive] = useState<Archive|null>(null);
  useEffect(()=>{
    if(!publicLive)return;
    const controller=new AbortController();
    fetch(uiPath("/market.json"),{signal:controller.signal})
      .then(r=>{if(!r.ok)throw Error("Archive unavailable");return r.json()})
      .then(value=>{if(!controller.signal.aborted&&value&&Array.isArray(value.stations))setArchive(value)})
      .catch(()=>{});
    return ()=>controller.abort();
  },[]);
  const grade=board?.grade;
  const prepared=useMemo(()=>{
    if(!archive||(grade!=="E10"&&grade!=="U91"))return null;
    try{return prepareArchive(archive,grade)}catch{return null}
  },[archive,grade]);
  return useMemo(()=>{
    if(!board||board.source!=="qld"||!prepared||!board.selected||!board.sites)return board;
    try{
      const server=board.livePrediction;
      const forecast=server?.model===ADAPTIVE_MODEL&&server.learning?.mode==='validated'&&server.stationId===board.selected.id&&server.grade===board.grade&&server.checkedAt===board.checkedAt?server:predictLive(prepared,board.sites,board.selected.id,board.checkedAt);
      const archived=prepared.stations.get(board.selected.id), current=board.sites.find(s=>s.id===board.selected!.id);
      const match=archived&&current&&Math.abs(archived.lat-current.lat)<=.015&&Math.abs(archived.lng-current.lng)<=.015;
      return {...board,
        livePrediction:forecast&&forecast.tenths===board.selected.tenths?forecast:undefined,
        combinedHistory:match?combinedDailyHistory(prepared,board.selected.id,board.checkedAt,board.history):undefined};
    }catch{return board}
  },[board,prepared]);
}
