import {PLACES} from './places.mjs';
import {finite,xy} from './model.mjs';

const hour=3600000;
const weight=p=>Math.exp(-Math.hypot(...xy(p))/150);
const cities=Object.keys(PLACES).filter(id=>id.startsWith('c'));
const weights=Object.fromEntries(cities.map(id=>[id,weight(PLACES[id])]));
const round=x=>Math.round(x*1000)/1000;
function regional(rows,metric,min){
  let total=0,sum=0,n=0;
  for(const [id,p] of Object.entries(rows||{})){
    if(!weights[id]||!finite(p[metric]))continue;
    total+=weights[id];sum+=weights[id]*p[metric];n++;
  }
  if(n>=min)return round(sum/total);
}

// Keep compact hourly values in the board so the browser only needs one issue.
export function drivers(s){
  const out={};
  function put(h,k,v){if(finite(v))(out[h]??={})[k]=v}
  for(const [h,rows] of Object.entries(s.history)){
    put(h,'bj',rows.c0?.pm);
    for(const k of ['pm','so2'])put(h,k,regional(rows,k,cities.length*.6));
  }
  for(const k of ['rh','pbl','w10']){
    for(const [h,a] of Object.entries(s.analysis))put(h,k,a[k]);
    put(s.h,k,s.grid?.c0?.[k]?.[0]);
  }
  put(s.h,'traffic',regional(s.traffic,'index',4));
  return out;
}

export function failedFeeds(status){
  const result={air:0,ground:0,grid:0,traffic:0,heat:0};
  for(const [name,v] of Object.entries(status)){
    if(v.ok)continue;
    const group=/^(CAMS|Weather)/.test(name)?'grid':name.startsWith('Airport')?'ground':
      name.startsWith('Traffic')?'traffic':name.startsWith('FIRMS')?'heat':'air';
    result[group]++;
  }
  return result;
}

// Recalculate after the night and afternoon satellite passes have arrived.
export function passTime(h){
  const day=Math.floor((h+8)/24)*24-8;
  return h>=day+20?day+20:h>=day+9?day+9:day-4;
}

export function heatSummary(detections,at){
  const h=Math.floor(at/hour),cells=new Map(),seen=new Set();
  for(const p of detections){
    if(p.ms>at||p.ms<at-168*hour||!['N','D'].includes(p.period))continue;
    const key=[p.sat,p.ms,p.lat,p.lon].join('/');
    if(seen.has(key))continue; // the 24-hour and weekly files overlap
    seen.add(key);
    const lat=Math.round(p.lat*50)/50,lon=Math.round(p.lon*50)/50,id=lat+','+lon;
    if(!cells.has(id))cells.set(id,{lat,lon,days:new Set(),nights:new Map(),daytime:[]});
    const c=cells.get(id),day=Math.floor((p.ms/hour+8)/24)*24-8;
    c.days.add(day);
    if(p.period==='D'){c.daytime.push([day,p]);continue}
    const night=c.nights.get(day)||{};
    if(finite(p.brightness)&&(!finite(night.temp)||p.brightness>night.temp))night.temp=p.brightness;
    if(finite(p.power)&&(!night.peak||p.power>night.peak.power))night.peak=p;
    c.nights.set(day,night);
  }
  const sites=[],totals={},night=Math.floor((h+8-9)/24)*24-8;
  function add(day,p,k){
    if(!finite(p?.power))return;
    const row=totals[day+k]??={k,t:0,n:0,power:0};
    row.t+=p.ms/hour;row.n++;
    row.power+=p.power*weight([null,p.lat,p.lon]);
  }
  for(const c of cells.values()){
    if(c.days.size>=5&&c.nights.size>=3){
      sites.push({lat:c.lat,lon:c.lon,days:c.days.size,nights:c.nights.size,temp:c.nights.get(night)?.temp??null});
      for(const [d,n] of c.nights)if(d+9<=h)add(d,n.peak,'factory');
    }else{
      for(const [d,p] of c.daytime)if(d+20<=h)add(d,p,'field');
    }
  }
  const passes={};
  for(const {k,t,n,power} of Object.values(totals))(passes[Math.floor(t/n)]??={})[k]=round(power);
  return {h,night,sites,passes};
}
