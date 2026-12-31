import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,epoch,fires,HOUR,metar,readGrid} from '../core/feeds.mjs';
import {heatSummary} from '../core/graphics.mjs';

const at=Date.parse('2026-12-30T05:36:00Z'),h=epoch(at);
const modis='latitude,longitude,brightness,scan,track,acq_date,acq_time,satellite,confidence,version,bright_t31,frp,daynight\n';
const viirs='latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight\n';
const pixel='48,120,325.65,1.1,1.3,2026-12-30,0105,A,94,6.1NRT,293.15,31.8,N\n';

test('expanded satellite area, platform, pixel dimensions, bands and detection time',()=>{
  const s={at,h,fires:[]};
  const data=modis+pixel+pixel.replace(',A,',',T,').replace('0105','45')+
    pixel.replace('48,120','49,120')+pixel.replace('0105','0537')+
    pixel.replace('0105','')+pixel.replace('12-30','12-28');
  assert.deepEqual(fires(data,s,'MODIS'),{count:2,last:h-4});
  assert.deepEqual(s.fires[0],{sat:'Aqua',instrument:'MODIS',lat:48,lon:120,
    ms:Date.parse('2026-12-30T01:05Z'),period:'N',power:31.8,confidence:94,
    brightness:52.5,brightnessIR:20,scanKm:1.1,trackKm:1.3});
  assert.equal(s.fires[1].sat,'Terra');
  assert.deepEqual(fires(viirs,s,'S-NPP'),{count:0,last:null});
  assert.throws(()=>fires('<html>',s,'MODIS'),/Bad satellite/);
  fires(viirs+pixel.replace('A,94','N21,nominal'),s,'NOAA-21');
  assert.equal(s.fires[2].confidence,'nominal');
  assert.equal(s.fires[2].brightnessIR,20);
});

test('recurrence counts distinct Beijing dates, avoids overlapping files and separates instruments',()=>{
  const v={sat:'NOAA-20',instrument:'VIIRS',ms:at-12*HOUR,period:'N',lat:40,lon:116,brightness:45,power:4};
  const m={...v,sat:'Aqua',instrument:'MODIS',power:200,brightness:100};
  assert.deepEqual(heatSummary([v,v,m],at).repeated,[]);
  const next={...m,ms:m.ms-24*HOUR};
  const both=heatSummary([v,v,m,next,next],at);
  assert.deepEqual(both.counts,{'NOAA-20':1,Aqua:2});
  assert.deepEqual(both.repeated,[{lat:40,lon:116,days:2,nights:2,temp:45}]);
  assert.deepEqual(both.sites,[]);
  const week=Array.from({length:5},(_,i)=>({...v,ms:v.ms-i*24*HOUR}));
  const old=heatSummary(week,at);
  const all=heatSummary([...week,...week.map(p=>({...p,lat:48})),m,next,
    {...m,period:'D',lat:39,ms:at-24*HOUR},{...v,lat:48,period:'D',lon:115,ms:at-24*HOUR}],at);
  assert.equal(all.sites.length,2);
  assert.equal(all.sites[0].temp,45);
  assert.deepEqual(all.repeated,[]);
  assert.deepEqual(all.passes,old.passes);
});

test('profiles align with the issue and skip missing hours and underground pressure levels',()=>{
  const s={h,grid:{c0:{temp:[18]}}};
  const data={latitude:39.9,longitude:116.4,hourly_units:{temperature_2m:'°C'},hourly:{
    time:[h-1,h,h+1,h+3].map(t=>t*3600),temperature_2m:[0,1,2,3],temperature_120m:[2,3,4,5],
    surface_pressure:[924,1000,null,1002],wind_speed_925hPa:[11,12,13,14]
  }};
  readGrid(data,s,['c0'],'profile');
  assert.equal(s.profiles.start,h-24);
  assert.equal(s.profiles.units.temp2,'°C');
  const p=s.profiles.cities.c0;
  assert.equal(p.temp2.length,73);
  assert.deepEqual(p.temp2.slice(23,27),[0,1,2,null]);
  assert.deepEqual(p.w925.slice(23,27),[null,12,null,null]);
  assert.equal(p.temp120[24]-p.temp2[24],2);
  assert.deepEqual(s.grid,{c0:{temp:[18]}});
  assert.throws(()=>readGrid({...data,latitude:35},s,['c0'],'profile'),/location/);
});

test('airport visibility preserves thresholds, present weather and missing exact reports',()=>{
  const s={at,h,ground:{}};
  const report={icaoId:'ZBAA',obsTime:h*3600,lat:40,lon:116,visib:'6+',wgst:10};
  metar([report,{...report,icaoId:'ZBAD',visib:2.49,wxString:'HZ'},{...report,icaoId:'ZBTJ',visib:null},
    {...report,obsTime:at/1000+60,visib:1}],s);
  const r=s.ground[h];
  assert.equal(r.ZBAA.gust,5.1);
  assert.equal(r.ZBAA.visibilityKm,9.7);
  assert.equal(r.ZBAA.visibilityLowerBound,true);
  assert.equal(r.ZBAD.visibilityKm,4);
  assert.equal(r.ZBAD.visibilityLowerBound,false);
  assert.equal(r.ZBAD.weather,'HZ');
  assert.equal(r.ZBTJ.visibilityKm,null);
});

test('new feeds refresh an older issue, survive outages and retry incomplete weekly coverage',async()=>{
  const requests=[];
  let outage=true;
  const load=async url=>{
    const u=new URL(url);
    requests.push(u);
    if(url.endsWith('china_cities_20261230.csv'))return new Response('date,hour,type,北京\n20261230,13,PM2.5,50');
    if(u.hostname==='api.open-meteo.com'&&u.searchParams.get('latitude')==='39.9042'){
      const seq=Array.from({length:25},(_,i)=>i);
      return Response.json({latitude:39.9,longitude:116.4,hourly:{
        time:seq.map(i=>(h+i)*3600),wind_speed_100m:seq.map(()=>3),wind_direction_100m:seq.map(()=>230)
      }});
    }
    if(url.includes('MODIS_C6_1'))return new Response(modis+pixel+pixel.replace('12-30','12-28'));
    if(url.includes('J1_VIIRS_C2'))return new Response(viirs+pixel.replace('A,94','N20,nominal'));
    if(url.includes('J2_VIIRS_C2')&&(!outage||url.endsWith('24h.csv')))return new Response(viirs);
    return new Response('',{status:503});
  };
  const gather=prior=>collect(at,load,{h:h-1,heat:prior},async()=>{throw Error('offline')});
  const prior={h:h-1,passes:{[h-25]:{field:88}}};
  const first=await gather(prior);
  assert.equal(first.fc.net.length,25);
  const grids=requests.filter(u=>u.hostname.endsWith('open-meteo.com'));
  assert.equal(grids.length,7);
  assert.ok(grids.every(u=>Number(u.searchParams.get('forecast_hours'))>=49));
  assert.equal(first.status['Weather · profiles'].ok,false);
  assert.equal(first.profiles,undefined);
  assert.equal(first.fireRadiusKm,1000);
  assert.equal(first.fires.length,2);
  assert.deepEqual(first.heat.counts,{'NOAA-20':1,Aqua:2});
  assert.equal(first.heat.repeated.length,1);
  assert.deepEqual(first.heat.missing,['NOAA-21']);
  assert.deepEqual(first.heat.passes,prior.passes);
  assert.equal(requests.filter(u=>u.pathname.endsWith('7d.csv')).length,3);
  outage=false;
  const second=await gather(first.heat);
  assert.deepEqual(second.heat.missing,[]);
  assert.equal(requests.filter(u=>u.pathname.endsWith('7d.csv')).length,6);
  const third=await gather(second.heat);
  assert.equal(third.heat,second.heat);
  assert.equal(requests.filter(u=>u.pathname.endsWith('7d.csv')).length,6);
  assert.equal(requests.filter(u=>u.pathname.endsWith('24h.csv')).length,9);
});

test('a hotspot across the 600 km boundary cannot move the regional peak',()=>{
  const week=Array.from({length:5},(_,i)=>({sat:'NOAA-20',lat:45.299,lon:116.407,
    ms:at-(12+24*i)*HOUR,period:'N',power:5,brightness:45}));
  const extra={...week[0],lat:45.301,power:200,brightness:60};
  const old=heatSummary(week,at),wide=heatSummary([...week,extra],at);
  assert.ok(Object.keys(old.passes).length);
  assert.equal(wide.sites[0].temp,60);
  assert.deepEqual(wide.passes,old.passes);
});
