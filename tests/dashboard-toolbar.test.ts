import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DashboardToolbar } from "../components/dashboard-preferences";
import { CycleDial } from "../components/cycle-dial";
import { dashboardFilters,dashboardPreferencePatch,dashboardStation,dashboardStationSearchUrl,stationIdentity } from "../lib/dashboard-preferences";
import { defaultStation,type Board,type Filters,type PriceRow } from "../lib/board";
import { initialPreferences,loadPreferences } from "../lib/demo-preferences";
import { fuels,fuelName,fuelShort } from "../lib/fuels";
import { parseFilters } from "../server/board";

const liberty:PriceRow={id:"61477691",name:"Liberty Annerley",brand:"Liberty",address:"Annerley QLD",km:2,tenths:1759,reportedAt:1};
const freedom:PriceRow={id:defaultStation,name:"Freedom Fuels Mt Gravatt",brand:"Freedom Fuels",address:"Mt Gravatt QLD",km:0,tenths:1699,reportedAt:1};
const board:Board={state:"ready",source:"demo",grade:"E10",checkedAt:1,validForMs:60_000,selected:freedom,area:null,matches:1,rows:[liberty],notice:"",sites:[{...liberty,lat:-27.5,lng:153,suburb:"Annerley",postcode:"4103"}]};
const filters:Filters={station:liberty.id,grade:"E10",q:"",radius:5,sort:"price"};

test("toolbar resolves only the selected id, retaining identity but never a stale price during a reload",()=>{
  assert.deepEqual(dashboardStation(freedom.id,[board]),stationIdentity(freedom));
  assert.deepEqual(dashboardStation(liberty.id,[board]),stationIdentity(liberty));
  assert.deepEqual(dashboardStation(liberty.id,[],stationIdentity(liberty)),stationIdentity(liberty));
  assert.equal(dashboardStation("unknown",[board],stationIdentity(liberty)),null);
  assert.equal(dashboardStation(null,[board],stationIdentity(liberty)),null);
  assert.equal("tenths" in dashboardStation(liberty.id,[board])!,false);
});

test("fuel-only changes retain the favourite and selected linked station; explicit selection updates both once",()=>{
  const prefs={...initialPreferences,primary:freedom.id};
  const next={...prefs,...dashboardPreferencePatch("Diesel")};
  assert.equal(next.primary,freedom.id);
  assert.deepEqual(dashboardFilters(filters,"Diesel"),{...filters,grade:"Diesel"});
  assert.equal(dashboardFilters(filters,"E10"),filters);
  const station=stationIdentity(liberty);
  const selected=loadPreferences(JSON.stringify({...prefs,...dashboardPreferencePatch("U91",station)}));
  assert.equal(selected.primary,liberty.id);
  assert.equal(selected.grade,"U91");
  assert.deepEqual(dashboardFilters({...filters,station:freedom.id},"U91",station),{...filters,grade:"U91"});
  assert.equal({...prefs,primary:null,...dashboardPreferencePatch("U91")}.primary,null);
  assert.equal(dashboardFilters(null,"U91",station),null);
});

test("station searches use the existing grade-aware Queensland endpoint and validate input",()=>{
  assert.equal(dashboardStationSearchUrl(" ", "E10"),null);
  assert.equal(dashboardStationSearchUrl("a","E10"),null);
  assert.equal(dashboardStationSearchUrl("a".repeat(81),"E10"),null);
  const url=dashboardStationSearchUrl("  Liberty Oil Annerley ","U91",liberty.id)!;
  assert.ok(url.startsWith("/api/prices?"));
  const p=parseFilters(new URL(url,"https://example.test").searchParams)!;
  assert.equal(p.grade,"U91");assert.equal(p.station,liberty.id);assert.equal(p.q,"Liberty Oil Annerley");assert.equal(p.sort,"distance");
  const defaultId=parseFilters(new URL(dashboardStationSearchUrl("Brisbane","Opal")!,"https://example.test").searchParams)!.station;
  assert.equal(defaultId,defaultStation);
});

test("toolbar is one accessible button with the actual brand asset, short fuel label and all nine fuel choices",()=>{
  const render=(station:ReturnType<typeof dashboardStation>,grade:typeof fuels[number],loaded=true)=>renderToStaticMarkup(createElement(DashboardToolbar,{
    station,stationId:station?.id??null,primary:liberty.id,grade,loaded,onApply:()=>{},onBrowse:()=>{},
  }));
  const html=render(stationIdentity(liberty),"E10");
  assert.match(html,/class="ft-toolbar-pref"/);
  assert.match(html,/\/brands\/liberty\.png/);
  assert.match(html,/aria-label="Dashboard fuel preferences: Liberty Annerley, E10"/);
  assert.match(html,/aria-haspopup="dialog"/);
  assert.match(html,/<dialog[^>]*class="ft-pref-sheet"/);
  for(const grade of fuels){
    const view=render(stationIdentity(liberty),grade);
    assert.ok(view.includes('aria-label="Dashboard fuel preferences: Liberty Annerley, '+fuelName[grade]+'"'));
    assert.ok(view.includes('class="ft-toolbar-grade">'+fuelShort[grade]+'<'));
    assert.match(html,new RegExp('<option value="'+grade+'"'));
  }
  assert.match(render(null,"E10"),/No favourite station/);
  assert.doesNotMatch(render(null,"E10"),/\/brands\/liberty/);
  assert.match(render(null,"E10",false),/disabled=""/);
});

test("the actual selected station name appears directly under its price, even when there is no history",()=>{
  const html=renderToStaticMarkup(createElement(CycleDial,{board}));
  assert.match(html,/class="ft-dial-price-block".*169\.9.*class="ft-dial-station">Freedom Fuels Mt Gravatt/);
  assert.doesNotMatch(html,/class="ft-dial-station">Liberty Annerley/);
});
