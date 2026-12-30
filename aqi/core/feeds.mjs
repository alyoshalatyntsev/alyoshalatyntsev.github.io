import {PLACES} from './places.mjs';
import {predict,VERSION,finite,us,round} from './model.mjs';
import {heatSummary,heatDistance,heatRadiusKm,passTime} from './graphics.mjs';

export const HOUR=3600000;
export const epoch=ms=>Math.floor(ms/HOUR);
export const bjt=h=>new Date((h+8)*HOUR).toISOString().slice(0,13);
const ymd=h=>bjt(h).slice(0,10).replace(/-/g,'');
const asNumber=v=>v==null||String(v).trim()===''||!finite(+v)||+v===9999?null:+v;
const safe=(v,lo=0,hi=3000)=>{const n=asNumber(v);return n==null||n<lo||n>hi?null:n};
// Anchor each external forecast to its provider's timestamps. A stale page
// must never shift yesterday's forecast onto today's hours.
export function iqair(html,h){
  const text=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
    .replace(/<[^>]+>|&nbsp;|&#160;/g,' ').replace(/\s+/g,' ');
  const head=text.split('Hourly forecast')[0];
  const time=head.match(/(\d{1,2}):\d\d, (\w{3}) (\d{1,2}) Local time/i);
  const reading=head.match(/\b(\d{1,3}) US AQI/);
  const hourly=text.match(/Hourly forecast (.*?) Daily forecast/i)?.[1];
  if(!/Air quality in Beijing/i.test(head)||!hourly||!time||!reading)throw Error('Missing Beijing hourly forecast');
  const month='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(time[2]);
  // Match a real local calendar date, including the New Year rollover.
  const sourceHour=[h,h-1,h-2].find(t=>{
    const d=new Date((t+8)*HOUR);
    return d.getUTCMonth()===month&&d.getUTCDate()===+time[3]&&d.getUTCHours()===+time[1];
  });
  if(!finite(sourceHour))throw Error('Stale IQAir forecast');
  const values=Array(25).fill(null),observed=safe(reading[1],0,500);
  let t=sourceHour;
  for(const [,label,value] of hourly.matchAll(/\b(Now|(?:[01]?\d|2[0-3]):00) (\d{1,3})\b/g)){
    if(label!=='Now'){
      const gap=(parseInt(label)-((t+8)%24)+24)%24;
      if(!gap||gap>6)throw Error('Unexpected IQAir hour');
      t+=gap;
    }
    if(t>h+24)break;
    if(t>=h)values[t-h]=safe(value,0,500);
  }
  if(values.slice(1).filter(finite).length<12)throw Error('Incomplete IQAir forecast');
  return {values,sourceHour,observed};
}

// IQAir China serves the hourly table in the response. The global site
// renders the equivalent table in a browser. Validate both identically.
export async function readIQAir(h,pull=fetch,render=async()=>(await import('./iqair.mjs')).iqairPage()){
  try{
    const res=await pull('https://www.iqair.cn/cn-en/air-quality/china/beijing/beijing',{signal:AbortSignal.timeout(14000)});
    if(!res.ok){await res.body?.cancel();throw Error('HTTP '+res.status)}
    return {...iqair(await res.text(),h),site:'iqair.cn'};
  }catch(first){
    try{return {...iqair(await render(),h),site:'iqair.com'}}
    catch(e){throw Error([first.cause?.code||first.message,e.message].join(' / ').slice(0,100))}
  }
}

export function caiyun(data,h){
  const a=data?.forecastHourly?.aqi;
  if(!a?.brandInfo?.brands?.some(b=>b.brandId==='caiyun')||!Array.isArray(a.value))throw Error('Missing Caiyun data');
  const first=Date.parse(a.pubTime)/HOUR;
  if(!Number.isInteger(first)||first<h-2||first>h+2)throw Error('Stale Caiyun forecast');
  const values=Array.from({length:25},(_,i)=>safe(a.value[h+i-first],0,500));
  if(values.slice(1).filter(finite).length<10)throw Error('Incomplete Caiyun forecast');
  return values;
}
const cities=Object.keys(PLACES).filter(k=>k[0]==='c');
const keys={};
for(const [id,p] of Object.entries(PLACES))(keys[p[3]]??=new Map()).set(p[4],id);
const airMetrics={'PM2.5':'pm',PM10:'pm10',AQI:'cn',SO2:'so2',NO2:'no2',O3:'o3',CO:'co'};
const weather={wind_speed_10m:'w10',wind_direction_10m:'dir10',wind_speed_100m:'w100',wind_direction_100m:'dir',
  relative_humidity_2m:'rh',temperature_2m:'temp',precipitation:'rain',pressure_msl:'press',boundary_layer_height:'pbl',
  visibility:'vis',shortwave_radiation:'sun',cloud_cover:'cloud',wind_speed_850hPa:'w850',wind_direction_850hPa:'d850'};
const cams={pm2_5:'pm',pm10:'pm10',carbon_monoxide:'co',nitrogen_dioxide:'no2',sulphur_dioxide:'so2',ozone:'o3',dust:'dust',aerosol_optical_depth:'aod',uv_index:'uv'};
// Beijing, Tianjin and the eleven Hebei cities. Request separately so an
// unavailable level cannot prevent an ordinary wind forecast from issuing.
const profileCities=cities.slice(0,13);
const profile={temperature_2m:'temp2',temperature_80m:'temp80',temperature_120m:'temp120',temperature_180m:'temp180',
  dew_point_2m:'dew',wind_gusts_10m:'gust',cloud_cover_low:'lowCloud',surface_pressure:'surfacePressure',
  temperature_925hPa:'temp925',relative_humidity_925hPa:'rh925',geopotential_height_925hPa:'z925',
  wind_speed_925hPa:'w925',wind_direction_925hPa:'d925',snow_depth:'snowDepth',
  soil_moisture_0_to_1cm:'soilMoisture',precipitation_probability:'rainProbability'};
const columnsFor=kind=>kind==='air'?cams:kind==='profile'?profile:weather;
export const airports=['ZBAA','ZBAD','ZBTJ','ZBSJ','ZBZJ','ZBHH','ZBDS','ZBYN','ZBCF','ZBDT','ZSJN','ZSYT','ZSQD','ZYTL','ZBTL','ZBUL','ZBCD','ZBLA'];
// All dates inside the archive use UTC epoch hours. Only source adapters
// and UI formatting know which feeds publish China Standard Time.
export function readCSV(body,s,group,date){
  const [header,...lines]=body.trim().split(/\r?\n/);
  if(!/^date,hour,type,/.test(header.replace(/^\uFEFF/,'')))throw Error('Unrecognised header');
  const cols=header.split(',').map((name,i)=>[keys[group].get(name),i]).filter(([k])=>k);
  let rows=0,last=-Infinity;
  for(const l of lines){
    const row=l.split(','),k=airMetrics[row[2]];
    if(!k||row[0]!==date||!/^(?:[01]?\d|2[0-3])$/.test(row[1]))continue;
    const h=epoch(Date.UTC(+date.slice(0,4),+date.slice(4,6)-1,+date.slice(6),+row[1]-8));
    if(h>s.h||h<s.h-96)continue;
    const slice=s.history[h]??={};
    for(const [id,i] of cols){
      const v=safe(row[i],0,k==='cn'?500:3000);
      if(v==null)continue;
      (slice[id]??={})[k]=v;rows++;
      last=Math.max(last,h);
    }
  }
  if(!rows)throw Error('No matching readings');
  return {count:rows,last};
}
const registers=[['china_cities','city'],['china_sites','station'],['beijing_all','local'],['beijing_extra','local']];
const registerURL=(kind,day)=>'https://quotsoft.net/air/data/'+kind+'_'+day+'.csv';

// An early issue may have used the previous hour's reading. Only download
// the station tables once the city register has published this hour.
export async function readLateMeasurements(h,pull=fetch){
  const s={h,history:{}},day=ymd(h);
  async function load([kind,group]){
    const res=await pull(registerURL(kind,day),{signal:AbortSignal.timeout(12500)});
    if(!res.ok){await res.body?.cancel();throw Error('HTTP '+res.status)}
    readCSV(await res.text(),s,group,day);
  }
  await load(registers[0]);
  if(!finite(s.history[h]?.c0?.pm))throw Error('Beijing reading not yet available');
  await Promise.allSettled(registers.slice(1).map(load));
  return s.history[h];
}
function modelURL(ids,kind,full){
  const air=kind==='air', url=air?'https://air-quality-api.open-meteo.com/v1/air-quality':'https://api.open-meteo.com/v1/forecast';
  const params={latitude:ids.map(k=>PLACES[k][1]).join(','),longitude:ids.map(k=>PLACES[k][2]).join(','),
    timeformat:'unixtime',past_hours:full?74:air?1:24,forecast_hours:26,hourly:Object.keys(columnsFor(kind)).join(',')};
  if(!air)params.wind_speed_unit='ms';
  return url+'?'+new URLSearchParams(params);
}
export function readGrid(raw,s,ids,kind){
  const list=Array.isArray(raw)?raw:[raw],columns=columnsFor(kind),layer=kind==='profile';
  if(list.length!==ids.length)throw Error('Wrong grid size');
  const grid=layer?{}:s.grid,units={},start=layer?-24:0;
  let count=0;
  ids.forEach((id,j)=>{
    const data=list[j],a=data.hourly,pos=a.time.indexOf(s.h*3600);
    if(pos<0||!finite(data.latitude)||!finite(data.longitude)||Math.abs(data.latitude-PLACES[id][1])>.55||Math.abs(data.longitude-PLACES[id][2])>.55)throw Error('Wrong hour or location');
    const g=grid[id]??={};
    for(const [src,k] of Object.entries(columns)){
      if(!Array.isArray(a[src]))continue;
      if(layer)units[k]=data.hourly_units?.[src];
      g[k]=Array.from({length:25-start},(_,index)=>{
        const i=start+index;
        if(a.time[pos+i]!==3600*(s.h+i))return null;
        if(layer&&src.endsWith('_925hPa')&&!(asNumber(a.surface_pressure?.[pos+i])>925))return null;
        const x=asNumber(a[src][pos+i]);if(x==null)return null;
        count++;return k==='co'?Math.round(x)/1000:x;
      });
    }
    if(kind==='weather'){
      const winds=s.winds??={};
      for(let i=id==='c0'?0:Math.max(0,pos-24);i<=pos;i++){
        const h=a.time[i]/3600;if(!Number.isInteger(h))continue;
        const w100=asNumber(a.wind_speed_100m?.[i]);
        const w10=asNumber(a.wind_speed_10m?.[i]),w850=asNumber(a.wind_speed_850hPa?.[i]);
        // The first pair remains compatible with issues that stored only 100 m wind.
        if(h>=s.h-24&&h<=s.h&&[w100,w10,w850].some(finite)){
          (winds[h]??={})[id]=[w100,asNumber(a.wind_direction_100m?.[i]),
            w10,asNumber(a.wind_direction_10m?.[i]),w850,asNumber(a.wind_direction_850hPa?.[i]),
            asNumber(a.boundary_layer_height?.[i])];
        }
        if(id==='c0')s.analysis[h]={w100,w10,
          rh:asNumber(a.relative_humidity_2m?.[i]),pbl:asNumber(a.boundary_layer_height?.[i])};
      }
    }
  });
  if(!count)throw Error('Empty model');
  if(layer)s.profiles={start:s.h+start,units,cities:grid};
  return {count,last:s.h};
}
export function metar(rows,s){
  if(!Array.isArray(rows))throw Error('No reports');
  const times={};
  for(const r of rows){
    const h=Math.floor(r.obsTime/3600),id=r.icaoId;
    if(!airports.includes(id)||h>s.h||h<s.h-96||r.obsTime*1000>s.at||!finite(r.lat)||!finite(r.lon)||Math.hypot((r.lat-39.9)*111,(r.lon-116.4)*85)>620)continue;
    if((times[h+id]||0)>=r.obsTime)continue;
    times[h+id]=r.obsTime;
    const visibility=String(r.visib??''),miles=safe(visibility.replace(/\+$/,''),0,200);
    (s.ground[h]??={})[id]={time:r.obsTime*1000,lat:r.lat,lon:r.lon,wind:finite(r.wspd)?round(r.wspd*.514444):null,
      gust:finite(r.wgst)?round(r.wgst*.514444):null,visibilityKm:miles==null?null:round(miles*1.609344),
      visibilityLowerBound:miles!=null&&visibility.endsWith('+'),weather:r.wxString?.slice(0,40)??null,
      bearing:safe(r.wdir,0,360),temp:asNumber(r.temp),dew:asNumber(r.dewp),pressure:safe(r.altim,830,1100)};
  }
  if(!Object.keys(times).length)throw Error('No recent airport reports');
  return {count:Object.keys(times).length,last:Math.max(...Object.keys(s.ground).map(Number))};
}
export function tianqi(body,h){
  const arr=k=>JSON.parse(body.match(new RegExp('\\b'+k+'\\s*=\\s*(\\[[^\\]]+\\])'))?.[1]||'[]');
  const hours=arr('hoursTxt48'),values=arr('hoursData48');
  const first=parseInt(hours[0],10),offset=(first-((h+8)%24)+27)%24-3;
  if(offset>2||values.length<24||hours.length!==values.length)throw Error('Missing or stale forecast');
  const a=Array(25).fill(null);
  for(let i=0;i<values.length;i++){
    const t=i+offset;
    if(t>=0&&t<=24&&parseInt(hours[i],10)===(h+t+8)%24)a[t]=safe(values[i],1,500);
  }
  if(a.filter(finite).length<10)throw Error('Incomplete forecast');
  return a;
}
export function fires(text,s,sat,rows=s.fires,hours=24){
  const lines=text.trim().split(/\r?\n/),cols=lines.shift().split(',');
  const modis=sat==='MODIS',band=modis?'brightness':'bright_ti4';
  const required=['latitude','longitude','frp','acq_date','acq_time','confidence','daynight',band];
  if(modis)required.push('satellite');
  if(!required.every(k=>cols.includes(k)))throw Error('Bad satellite CSV');
  const temperature=v=>{const k=safe(v,150,1000);return k==null?null:round(k-273.15)};
  let count=0,last=null;
  for(const line of lines){
    const row=line.split(','),v=k=>row[cols.indexOf(k)],lat=asNumber(v('latitude')),lon=asNumber(v('longitude'));
    if(!finite(lat)||!finite(lon)||heatDistance({lat,lon})>heatRadiusKm)continue;
    const time=v('acq_time')??'',period=v('daynight');
    if(!/^\d{1,4}$/.test(time)||!['N','D'].includes(period))continue;
    const t=time.padStart(4,'0'),ms=Date.parse(v('acq_date')+'T'+t.slice(0,2)+':'+t.slice(2)+'Z');
    if(!finite(ms)||ms>s.at||ms<s.at-hours*HOUR)continue;
    const platform=modis?({A:'Aqua',T:'Terra'})[v('satellite')]:sat;
    if(!platform)continue;
    rows.push({sat:platform,instrument:modis?'MODIS':'VIIRS',lat,lon,ms,period,power:safe(v('frp'),0,100000),
      confidence:modis?safe(v('confidence'),0,100):v('confidence')?.slice(0,8),
      brightness:temperature(v(band)),brightnessIR:temperature(v(modis?'bright_t31':'bright_ti5')),
      scanKm:safe(v('scan'),0,20),trackKm:safe(v('track'),0,20)});
    count++;last=Math.max(last??0,epoch(ms));
  }
  return {count,last};
}
function traffic(raw,s,k){
  const d=raw.data,dt=d.updatetime;
  if(!/^\d{12}$/.test(dt))throw Error('No timestamp');
  const ms=Date.UTC(+dt.slice(0,4),+dt.slice(4,6)-1,+dt.slice(6,8),+dt.slice(8,10)-8,+dt.slice(10));
  if(ms>s.at+60000||ms<s.at-2*HOUR)throw Error('Stale traffic');
  const index=safe(d.detail.index,0,12),speed=safe(d.detail.road_network_speed,0,200);
  if(index==null&&speed==null)throw Error('Missing values');
  s.traffic[k]={index,speed,ms};return {count:1,last:epoch(ms)};
}
export async function collect(at=Date.now(),pull=fetch,previous=null,loadIQAir){
  const h=epoch(at);
  const s={h,at,version:VERSION,history:{},analysis:{},ground:{},grid:{},traffic:{},fires:[],fireRadiusKm:heatRadiusKm,status:{},fc:{}};
  const jobs=[async()=>{
    try{
      const {values,sourceHour,observed,site}=await readIQAir(h,pull,loadIQAir);
      s.iqair={h:sourceHour,us:observed,site};
      s.fc.iqair=values;
      s.status.IQAir={ok:true,count:values.slice(1).filter(finite).length,last:sourceHour};
    }catch(e){
      s.status.IQAir={ok:false,reason:e.message.slice(0,100)};
    }
  }];
  function queue(label,url,parse,format='json',timeout=12500){
    jobs.push(async()=>{
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
      try{
        const request=()=>pull(url,{signal:controller.signal,headers:{accept:'*/*'}});
        let res;
        try{res=await request()}
        catch(error){
          if(!label.startsWith('FIRMS')||controller.signal.aborted)throw error;
          await new Promise(resolve=>setTimeout(resolve,1500));
          res=await request();
        }
        if(!res.ok){await res.body?.cancel();throw Error('HTTP '+res.status)}
        const outcome=parse(await res[format]());
        s.status[label]={ok:true,...outcome};
      }catch(e){
        const reason=controller.signal.aborted?'Timeout':String(e.cause?.code||e.message).slice(0,100);
        s.status[label]={ok:false,reason};
      }finally{clearTimeout(timer)}
    });
  }
  const last=previous?.h??h-72;
  const depth=Math.min(3,Math.max(1,Math.ceil((h-last)/24)));
  for(let back=0;back<=depth;back++){
    const day=ymd(h-24*back);
    for(const [kind,group] of registers){
      if(back>0&&group!=='city')continue;
      queue(kind+' '+day,registerURL(kind,day),x=>readCSV(x,s,group,day),'text');
    }
  }
  // Isolate Beijing so a problem with one regional grid never suppresses the city.
  for(const type of ['weather','air']){
    for(const ids of [['c0'],cities.slice(1,30),cities.slice(30)]){
      queue((type==='air'?'CAMS':'Weather')+' · '+(ids.length===1?'Beijing':ids[0]==='c1'?'region A':'region B'),
        modelURL(ids,type,ids.length===1),x=>readGrid(x,s,ids,type));
    }
  }
  queue('Weather · profiles',modelURL(profileCities,'profile'),x=>readGrid(x,s,profileCities,'profile'));
  queue('Airport observations','https://aviationweather.gov/api/data/metar?ids='+airports.join(',')+'&format=json&hours=76',r=>metar(r,s));
  queue('2345 Tianqi','https://tianqi.2345.com/air-54511.htm',t=>{
    s.fc.tianqi=tianqi(t,h);return {count:s.fc.tianqi.filter(finite).length,last:h}
  },'text');
  // Public Xiaomi Weather client parameters used by the original Beijing logger.
  const forecast=new URLSearchParams({latitude:PLACES.c0[1],longitude:PLACES.c0[2],locationKey:'weathercn:101010100',
    days:15,appKey:'weather20151024',sign:'zUFJoAR2ZVrDy1vF3D07',isGlobal:'false',locale:'zh_cn'});
  queue('Caiyun','https://weatherapi.market.xiaomi.com/wtr-v3/weather/all?'+forecast,data=>{
    s.fc.caiyun=caiyun(data,h);
    return {count:s.fc.caiyun.slice(1).filter(finite).length,last:h};
  });
  for(const [id,code] of Object.entries({c0:131,c2:332,c6:150,c4:265,c10:307,c3:191}))
    queue('Traffic · '+PLACES[id][0],'https://jiaotong.baidu.com/trafficindex/city/details?cityCode='+code,x=>traffic(x,s,id));
  const weekly=[],prior=previous?.heat;
  const updateHeat=prior?.radiusKm!==heatRadiusKm||prior.h<passTime(h)||prior.missing?.length;
  for(const [sat,part] of [['NOAA-20','noaa-20-viirs-c2/csv/J1_VIIRS_C2'],
    ['NOAA-21','noaa-21-viirs-c2/csv/J2_VIIRS_C2'],['MODIS','modis-c6.1/csv/MODIS_C6_1']]){
    const base='https://firms.modaps.eosdis.nasa.gov/data/active_fire/'+part+'_Russia_Asia_';
    queue('FIRMS · '+sat,base+'24h.csv',x=>fires(x,s,sat),'text');
    if(updateHeat)queue('FIRMS weekly · '+sat,base+'7d.csv',x=>fires(x,s,sat,weekly,168),'text',35000);
  }
  let j=0;
  await Promise.all(Array.from({length:5},async()=>{while(j<jobs.length)await jobs[j++]()}));
  const missing=Object.entries(s.status).filter(([k,v])=>k.startsWith('FIRMS weekly')&&!v.ok).map(([k])=>k.split(' · ')[1]);
  const recent=prior&&h-prior.h<=48?prior:null;
  if(weekly.length){
    s.heat={...heatSummary([...weekly,...s.fires],at),missing};
    // Keep an outage from appearing as a drop in regional heat activity.
    if(missing.some(k=>k!=='MODIS'))s.heat.passes=recent?.passes??{};
  }else if(recent)s.heat=recent;
  return finish(s,previous);
}
export function finish(s,previous){
  const {h,history,grid,fc}=s;
  const old=previous?.city||{};
  for(let i=h-4;i<=h;i++){
    if(finite(old[i]?.pm)&&!finite(history[i]?.c0?.pm))(history[i]??={}).c0={pm:old[i].pm,cn:old[i].cn};
  }
  const obsHour=[h,h-1,h-2,h-3].find(t=>finite(history[t]?.c0?.pm));
  s.obsHour=obsHour??null;
  const g=grid.c0||{};
  if(g.w100)fc.w100=g.w100;if(g.w10)fc.w10=g.w10;
  if(g.pm)fc.cams=g.pm.map(us);
  const now=history[obsHour]||{};
  if(finite(obsHour)){
    const start=now.c0.pm;
    fc.flat=Array(25).fill(us(start));
    if(g.w100?.filter(finite).length>=19&&g.dir?.filter(finite).length>=19){
      const result=predict({h,now,grid,past:history,age:h-obsHour});
      fc.net=result.net.map(us);fc.transport=result.transport.map(us);
      s.pmfc=result.net;s.detail=result.detail;
    }
  }
  s.count=Object.values(now).filter(v=>finite(v.pm)).length;
  s.mode=!finite(obsHour)?'missing':!fc.net?'weather missing':obsHour<h||s.count<50||!g.pm?'partial':'ready';
  return s;
}
