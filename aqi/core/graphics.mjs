import {PLACES} from './places.mjs';
import {finite,xy} from './model.mjs';

const hour=3600000;
export const heatRadiusKm=1000;
// Use the same Beijing-centred projection as the coverage maps.
export const heatDistance=({lat,lon})=>Math.hypot((lat-39.904)*111.2,(lon-116.407)*85.3);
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

function viirsStats(rows){
  const days=new Set(),nights=new Map(),daytime=[];
  for(const [day,p] of rows){
    days.add(day);
    if(p.period==='D'){daytime.push([day,p]);continue}
    const night=nights.get(day)||{};
    if(finite(p.brightness)&&(!finite(night.temp)||p.brightness>night.temp))night.temp=p.brightness;
    if(finite(p.power)&&(!night.peak||p.power>night.peak.power))night.peak=p;
    nights.set(day,night);
  }
  return {days:days.size,nights,daytime,persistent:days.size>=5&&nights.size>=3};
}

export function heatSummary(detections,at){
  const h=Math.floor(at/hour),cells=new Map(),seen=new Set(),counts={};
  for(const p of detections){
    if(!finite(p.ms)||p.ms>at||p.ms<at-168*hour||!['N','D'].includes(p.period)||!(heatDistance(p)<=heatRadiusKm))continue;
    const key=[p.sat,p.ms,p.lat,p.lon].join('/');
    if(seen.has(key))continue; // the 24-hour and weekly files overlap
    seen.add(key);
    counts[p.sat]=(counts[p.sat]||0)+1;
    const lat=Math.round(p.lat*50)/50,lon=Math.round(p.lon*50)/50,id=lat+','+lon;
    if(!cells.has(id))cells.set(id,{lat,lon,days:new Set(),nights:new Set(),viirs:[]});
    const c=cells.get(id),day=Math.floor((p.ms/hour+8)/24)*24-8;
    c.days.add(day);
    if(p.period==='N')c.nights.add(day);
    // MODIS can corroborate repeat activity. Its larger pixels and different
    // brightness band stay out of VIIRS temperature and power comparisons.
    if(p.instrument!=='MODIS')c.viirs.push([day,p]);
  }
  const sites=[],repeated=[],totals={},night=Math.floor((h+8-9)/24)*24-8;
  function add(day,p,k){
    if(!finite(p?.power))return;
    const row=totals[day+k]??={k,t:0,n:0,power:0};
    row.t+=p.ms/hour;row.n++;
    row.power+=p.power*weight([null,p.lat,p.lon]);
  }
  for(const {lat,lon,days,nights,viirs} of cells.values()){
    const full=viirsStats(viirs),temp=full.nights.get(night)?.temp??null;
    if(full.persistent)sites.push({lat,lon,days:full.days,nights:full.nights.size,temp});
    else if(days.size>=2)repeated.push({lat,lon,days:days.size,nights:nights.size,temp});
    // Apply the historical radius before classifying a cell or selecting a
    // nightly peak. A cell can straddle the 600 km boundary.
    const originals=viirs.filter(([,p])=>heatDistance(p)<=600);
    if(!originals.length)continue;
    const local=originals.length===viirs.length?full:viirsStats(originals);
    if(local.persistent){
      for(const [d,n] of local.nights)if(d+9<=h)add(d,n.peak,'factory');
    }else{
      for(const [d,p] of local.daytime)if(d+20<=h)add(d,p,'field');
    }
  }
  const passes={};
  for(const {k,t,n,power} of Object.values(totals))(passes[Math.floor(t/n)]??={})[k]=round(power);
  return {h,night,radiusKm:heatRadiusKm,counts,sites,repeated,passes};
}
