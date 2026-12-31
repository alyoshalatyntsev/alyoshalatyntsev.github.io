import {collect,epoch,bjt} from './feeds.mjs';
import {us,finite} from './model.mjs';
import {PLACES} from './places.mjs';
import {drivers,failedFeeds} from './graphics.mjs';
import {inputCoverage} from './input-coverage.mjs';

export const catalogue=Object.fromEntries(Object.entries(PLACES).map(([id,p])=>[id,p.slice(0,4)]));
const limit=(dict,cut)=>Object.fromEntries(Object.entries(dict).filter(([h])=>Number(h)>=cut));
const failedRequests=status=>Object.entries(status).filter(([,v])=>!v.ok).map(([name,v])=>[name,v.reason]);
export function mergeReadings({city,lines},history){
  for(const [t,rows] of Object.entries(history)){
    const c=rows.c0;
    if(c){
      const o=city[t]??={};
      if(finite(c.pm)){o.pm=c.pm;o.us=us(c.pm)}
      if(finite(c.cn))o.cn=c.cn;
    }
    const l=lines[t]??={};
    for(const [id,p] of Object.entries(rows)){
      if(finite(p.pm)||finite(p.cn))l[id]=[p.pm??l[id]?.[0]??null,p.cn??l[id]?.[1]??null];
    }
  }
}
export function merge(board,s){
  const high=Math.max(board?.h??0,s.h);
  const city=limit(board?.city||{},high-24*45),runs=limit(board?.runs||{},high-24*45);
  const lines=limit(board?.lines||{},high-24*4);
  mergeReadings({city,lines},s.history);
  for(const [h,a] of Object.entries(s.analysis)){
    if(finite(a.w100))(city[h]??={}).w100=a.w100;
  }
  for(const [h,a] of Object.entries(s.ground)){
    if(finite(a.ZBAA?.wind))(city[h]??={}).ground=a.ZBAA.wind;
  }
  if(finite(s.iqair?.us))(city[s.iqair.h]??={}).iqair=s.iqair.us;
  const missing=failedRequests(s.status);
  runs[s.h]??={at:s.at,fc:s.fc,mode:s.mode,obsHour:s.obsHour,count:s.count,failed:missing.length,
    inputs:missing.length?{total:Object.keys(s.status).length,missing,coverage:inputCoverage(s)}:undefined,
    errors:failedFeeds(s.status)};
  const history=limit(board?.drivers||{},high-24*7);
  for(const [h,row] of Object.entries(drivers(s)))history[h]={...history[h],...row};
  const latest=Math.max(...Object.keys(runs).filter(t=>runs[t].fc.net).map(Number),board?.latest??0);
  return {h:high,city,runs,lines,drivers:history,heat:s.h===high?s.heat:board.heat,latest:latest||null};
}
export function summary(s){
  return {h:s.h,beijing:bjt(s.h),at:s.at,mode:s.mode,observation:s.obsHour,pm:s.history[s.obsHour]?.c0?.pm,
    stationsAndCities:s.count,grid:Object.keys(s.grid).length,leads:(s.fc.net?.length??1)-1,
    profiles:Object.keys(s.profiles?.cities||{}).length,heat24h:s.fires?.length,
    heatWeek:s.heat&&{asOf:bjt(s.heat.h),radiusKm:s.heat.radiusKm,bySatellite:s.heat.counts,
      persistent:s.heat.sites.length,otherRepeat:s.heat.repeated?.length,missing:s.heat.missing},
    missing:failedRequests(s.status)};
}
export const runkey=h=>'issues/'+h;
export async function publish(store,at=Date.now(),gather=collect){
  const h=epoch(at),key=runkey(h);
  const [present,head]=await Promise.all([store.get(key),store.get('rolling')]);
  if(present&&head?.data?.runs?.[h])return {...summary(present.data),reused:true};
  let s=present?.data;
  if(!s){
    s=await gather(at,fetch,head?.data);
    if(s.h!==h)throw Error('Mismatched issuance');
    if(!s.fc.net){
      // An outage is a failed attempt, never an issued forecast. It can be retried.
      await store.put('last-attempt',summary(s));
      return {...summary(s),retry:true};
    }
    if(!await store.put(key,s,'new')){
      const saved=await store.get(key);if(!saved)throw Error('Issue write failed');
      s=saved.data;
    }
  }
  for(let i=0;i<5;i++){
    const prev=i?await store.get('rolling'):head;
    if(prev?.data.runs[h])return {...summary(s),reused:true};
    if(await store.put('rolling',merge(prev?.data,s),prev?.tag??'new'))return summary(s);
  }
  throw Error('Concurrent update. Safe to retry.');
}
export async function readAPI(path,store){
  if(path==='/api/places')return catalogue;
  if(path==='/api/board')return (await store.get('rolling'))?.data??null;
  if(path==='/api/status'){
    const [head,attempt]=await Promise.all([store.get('rolling'),store.get('last-attempt')]);
    const b=head?.data;
    return {last:b?.h??null,run:b?.runs[b?.h]??null,lastFailure:attempt?.data??null};
  }
  const m=path.match(/^\/api\/issue\/(\d{6,7})$/);
  if(m)return (await store.get(runkey(Number(m[1]))))?.data??null;
  return undefined;
}
export async function gzip(obj){
  const stream=new Response(JSON.stringify(obj)).body.pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
export async function gunzip(stream){
  return new Response(stream.pipeThrough(new DecompressionStream('gzip'))).json();
}
