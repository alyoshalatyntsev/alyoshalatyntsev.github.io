import test from 'node:test';
import assert from 'node:assert/strict';
import {readGrid,fires} from '../core/feeds.mjs';
import {heatSummary,passTime,drivers,failedFeeds} from '../core/graphics.mjs';

const hour=3600000,at=Date.parse('2026-12-30T13:36+08:00'),h=Math.floor(at/hour);
test('keep surface weather and earlier wind directions separate from forward hourly runs',()=>{
 const s={h,grid:{},analysis:{}};
 readGrid({latitude:39.9,longitude:116.4,hourly:{
   time:[h-2,h-1,h,h+1].map(t=>t*3600),wind_speed_100m:[2,3,4,5],
   wind_direction_100m:[0,270,180,90],wind_speed_10m:[1,2,3,4],wind_direction_10m:[100,110,120,130],
   wind_speed_850hPa:[12,10,9,8],wind_direction_850hPa:[125,145,165,185],relative_humidity_2m:[20,15,12,10],
   boundary_layer_height:[300,400,500,700]
 }},s,['c0'],'weather');
 assert.deepEqual(s.winds[h-2].c0,[2,0,1,100,12,125,300]);
 assert.deepEqual(s.winds[h].c0,[4,180,3,120,9,165,500]);
 assert.equal(s.winds[h+1],undefined);
 assert.deepEqual(s.grid.c0.dir.slice(0,2),[180,90]);
 assert.equal(s.analysis[h-1].rh,15);
 assert.equal(s.analysis[h-2].pbl,300);
});
test('VIIRS day/night and brightness, excluding future or out-of-area pixels',()=>{
 const s={h,at,fires:[]};
 fires('latitude,longitude,frp,bright_ti4,acq_time,acq_date,confidence,daynight\n'+
   '39,116,8.2,325.65,1842,2026-12-29,nominal,N\n'+
   '39,116,2,310,0610,2026-12-30,nominal,D\n'+
   '50,120,21,327,2111,2026-12-29,nominal,N',s,'J1');
 assert.equal(s.fires.length,1);assert.equal(s.fires[0].period,'N');
 assert.equal(s.fires[0].brightness,52.5);
 assert.equal(passTime(h),h-4);assert.equal(passTime(h-5),h-17);
 assert.equal(passTime(h+8),h+7);
});
test('require five distinct days and three nights, count duplicate pixels once and take night peak',()=>{
 const rows=Array.from({length:5},(_,i)=>({ms:(h-11-i*24)*hour,period:i<3?'N':'D',power:5,brightness:45,lat:40,lon:116,sat:'J1'}));
 const other={...rows[0],lat:39,period:'D',ms:(h-24)*hour};
 const result=heatSummary([...rows,...rows,{...rows[0],sat:'J2',brightness:50},other,other],at);
 assert.deepEqual(result.sites,[{lat:40,lon:116,days:5,nights:3,temp:50}]);
 assert.ok(result.passes[h-24].field<=5);
 assert.equal(heatSummary([...rows.slice(0,4),...rows.slice(0,4)],at).sites.length,0);
 assert.equal(heatSummary([...rows.slice(0,4),{...rows[4],ms:at-169*hour}],at).sites.length,0);
 assert.equal(heatSummary([...rows.slice(1),{...rows[0],period:'D'}],at).sites.length,0);
});
test('exclude incomplete regional samples and group failed requests',()=>{
 const s={h,history:{[h]:{c0:{pm:50}}},analysis:{},traffic:{c0:{index:1.9}}};
 assert.deepEqual(drivers(s)[h],{bj:50});
 assert.deepEqual(failedFeeds({'Traffic · Beijing':{ok:false},'FIRMS · N20':{ok:false},'CAMS · Beijing':{ok:true}}),
  {air:0,ground:0,grid:0,traffic:1,heat:1});
});

import {penalties,weekly,scale} from '../core/errors.mjs';
test('relative errors weight the two lead bands equally, leaving missing targets out',()=>{
 const runs={};
 for(let i=1;i<=7;i++){
   const fc={net:[]};fc.net[i]=i===7?50:0;
   runs[h-i]={fc};
 }
 assert.equal(scale(1),4.2);assert.equal(scale(9),19.4);
 const p=penalties({runs,city:{[h]:{us:0},[h+1]:{us:null}}},'net');
 assert.equal(p[h],(9/scale(7))**2/2);assert.equal(p[h+1],undefined);
});
test('seven-day mean includes the first match and counts only matched hours in the last week',()=>{
 const scores=Object.fromEntries(Array.from({length:169},(_,t)=>[t,1]));
 const counts={};
 assert.deepEqual(weekly(scores,counts),scores);
 assert.deepEqual([counts[0],counts[166],counts[167],counts[168]],[1,167,168,168]);
 for(let i=1;i<=43;i++)delete scores[i];
 for(let i=169;i<=211;i++)scores[i]=2;
 assert.equal(weekly(scores,counts)[168],1);assert.equal(counts[168],125);
 assert.equal(weekly(scores)[169],127/126);
 assert.equal(weekly(scores)[211],211/168);
 delete scores[180];assert.equal(weekly(scores)[180],undefined);
 assert.deepEqual(weekly({}),{});
 const sparse={};
 assert.deepEqual(weekly({1:0,2:null,3:NaN,168:2,169:4,500:7},sparse),{1:0,168:1,169:3,500:7});
 assert.deepEqual(sparse,{1:1,168:2,169:2,500:1});
});
test('China AQI forecasts are scored against the reported China index',()=>{
 const runs={[h-1]:{fc:{caiyun:[null,50],tianqi:[null,100]}}},city={[h]:{us:20,cn:50}};
 assert.equal(penalties({runs,city},'caiyun')[h],0);
 assert.equal(penalties({runs,city},'tianqi')[h],(25/4.2)**2);
});
