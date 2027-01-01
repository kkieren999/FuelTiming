import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {prepareArchive,examplesFor,estimate,TRAINING_DAYS} from "../../lib/live-forecast.ts";

const archive=JSON.parse(gunzipSync(readFileSync(new URL("../../data/brisbane.json.gz",import.meta.url))));
const first=Math.round((Date.parse("2025-12-31")-Date.parse(archive.start))/86400000)+1;
const results={};
for(const grade of ["E10","U91"]){
  const data=prepareArchive(archive,grade);
  let eligible=0,matched=0,n=0,brier=0,baseline=0,wait=0,rises=0,savings=0,delta=0,fill=0,fillDelta=0;
  for(const [id,s] of data.stations){
    const all=examplesFor(data,id);
    for(let day=first;day+5<data.length;day+=7){
      const train=all.filter(e=>e.day+5<day&&e.day>=day-TRAINING_DAYS);
      if(train.length<30)continue;
      const p=s.prices[grade][day],stats=data.stats[day],future=s.prices[grade].slice(day+1,day+6);
      if(p===null||!stats||stats.count<data.minCoverage||future.length!==5||future.some(x=>x===null))continue;
      eligible++;
      const f=estimate(train,p,stats);if(!f)continue;
      matched++;
      for(let h=0;h<5;h++){
        const rise=Number(future.slice(0,h+1).some(x=>x-p>=10-1e-9)),saving=Number(future.slice(0,h+1).some(x=>x-p<=-3+1e-9));
        const br=(1+train.filter(e=>e.rises[h]).length)/(train.length+2),bs=(1+train.filter(e=>e.savings[h]).length)/(train.length+2);
        brier+=(f.riseProbability[h]-rise)**2+(f.savingProbability[h]-saving)**2;
        baseline+=(br-rise)**2+(bs-saving)**2;n+=2;
        if(f.decisions[h]==="WAIT"){wait++;rises+=rise;savings+=saving;delta+=future[h]-p}
        if(f.decisions[h]==="FILL UP"){fill++;fillDelta+=future[h]-p}
      }
    }
  }
  results[grade]={eligible,matched,brier:brier/n,baseline:baseline/n,wait,
    waitRiseRate:wait?rises/wait:null,waitSavingRate:wait?savings/wait:null,waitMeanEndDelta:wait?delta/wait:null,fill,fillMeanEndDelta:fill?fillDelta/fill:null};
}
console.log(JSON.stringify(results,null,2));
