import { build } from "esbuild";
import { mkdirSync, readdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { prepareArchive, examplesFor } from "../lib/live-forecast.ts";

const out = "dist/public-pages", base = "/FuelTiming/";
const api = "https://fueltiming-api.fueltimingau.workers.dev";
rmSync(out,{recursive:true,force:true});
mkdirSync(out,{recursive:true});
await build({
  entryPoints:["public-live/client.tsx"], outdir:out, format:"esm", splitting:true,
  chunkNames:"chunks/[name]-[hash]", bundle:true,minify:true,platform:"browser",target:"es2022",jsx:"automatic",
  external:["/icon.svg"], define:{
    "process.env.NODE_ENV":JSON.stringify("production"),
    "process.env.NEXT_PUBLIC_FUELTIMING_PUBLIC_LIVE":JSON.stringify("1"),
    "process.env.NEXT_PUBLIC_FUELTIMING_API_BASE":JSON.stringify(api),
  },
});
const css=join(out,"client.css");
writeFileSync(css,readFileSync(css,"utf8").replaceAll("/icon.svg",base+"icon.svg"));
for(const size of [192,512])copyFileSync("public/icon-"+size+".png",join(out,"icon-"+size+".png"));
copyFileSync("app/icon.svg",join(out,"icon.svg"));
mkdirSync(join(out,"brands"),{recursive:true});
for(const file of readdirSync("public/brands")) if(/^[a-z0-9-]+\.(svg|png)$/.test(file))copyFileSync(join("public/brands",file),join(out,"brands",file));
for(const font of ["inter","manrope"])copyFileSync("node_modules/@fontsource-variable/"+font+"/files/"+font+"-latin-wght-normal.woff2",join(out,font+".woff2"));
writeFileSync(join(out,"market.json"),gunzipSync(readFileSync("data/brisbane.json.gz")));
// Derived reference contains only the already-public historical archive, not live quotes.
const archive=JSON.parse(readFileSync(join(out,"market.json"),"utf8"));
for(const grade of ["E10","U91"]){
  const a=prepareArchive(archive,grade),dir=join(out,"alert-reference/v1",grade);
  const cohort=[...a.stations.keys()];mkdirSync(dir,{recursive:true});
  for(const [id,s] of a.stations){
    const examples=examplesFor(a,id).filter(e=>e.day>=a.length-365).map(e=>[e.day,...e.feature,...e.deltas]);
    if(examples.length<30)continue;
    writeFileSync(join(dir,id+".json"),JSON.stringify({grade,id,lat:s.lat,lng:s.lng,start:a.start,end:a.end,minCoverage:a.minCoverage,cohort,examples}));
  }
}
copyFileSync("public-live/sw.js",join(out,"sw.js"));
const manifest={name:"FuelTiming · Queensland",short_name:"FuelTiming",description:"Compare reported Queensland fuel prices and explore historical replay.",lang:"en-AU",id:base,scope:base,start_url:base,display:"standalone",background_color:"#f4f7f5",theme_color:"#07533e",icons:[192,512].map(n=>({src:base+"icon-"+n+".png",sizes:n+"x"+n,type:"image/png"}))};
writeFileSync(join(out,"manifest.webmanifest"),JSON.stringify(manifest));
// A content version gives each release fresh asset URLs without invalidating
// older HTML documents that still refer to the stable entry files.
const assetVersion=createHash("sha256").update(readFileSync(join(out,"client.js"))).update(readFileSync(css)).digest("hex").slice(0,16);
const html='<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><title>FuelTiming · Queensland</title><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#07533e"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="FuelTiming"><link rel="icon" href="'+base+'icon.svg"><link rel="apple-touch-icon" href="'+base+'icon-192.png"><link rel="manifest" href="'+base+'manifest.webmanifest"><style>@font-face{font-family:Inter Variable;font-weight:100 900;src:url('+base+'inter.woff2) format("woff2");font-display:swap}@font-face{font-family:Manrope Variable;font-weight:200 800;src:url('+base+'manrope.woff2) format("woff2");font-display:swap}</style><link rel="stylesheet" href="'+base+'client.css?v='+assetVersion+'"><script type="module" src="'+base+'client.js?v='+assetVersion+'"></script></head><body><div id="app"><div class="loading">Opening FuelTiming…</div></div></body></html>';
writeFileSync(join(out,"index.html"),html);
mkdirSync(join(out,"replay"),{recursive:true});writeFileSync(join(out,"replay/index.html"),html);
writeFileSync(join(out,".nojekyll"),"");
for(const path of ["index.html","replay/index.html","client.js","client.css","manifest.webmanifest","icon.svg","market.json","sw.js"])assert.ok(existsSync(join(out,path)),path);
for(const match of html.matchAll(/(?:src|href)="\/FuelTiming\/([^"]+)"/g))assert.ok(existsSync(join(out,match[1].split("?")[0])),match[1]);
const bundle=readFileSync(join(out,"client.js"),"utf8");
const chunks=existsSync(join(out,"chunks"))?readdirSync(join(out,"chunks")).filter(x=>x.endsWith(".js")).map(x=>readFileSync(join(out,"chunks",x),"utf8")).join(""):"";
assert.ok((bundle+chunks).includes(api),"missing public API endpoint");
assert.ok(!(bundle+chunks).includes("SubscriberToken="),"credential header must not be present in the browser bundle");
assert.ok(!(bundle+chunks).includes("QLD_FUEL_TOKEN"),"no token binding in frontend");
console.log("Public Pages build passed static asset and API boundary checks.");

