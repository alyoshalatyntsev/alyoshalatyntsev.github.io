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
import {errorLogAxis} from '../forecast-axis.js';
import {errorSeries} from '../timelines.js';
import {errorDefaults} from '../shared.js';
test('switching between hourly and rolling errors keeps the selected lead and the full history',()=>{
 assert.deepEqual(errorDefaults,{errorPeriod:'week',errorLead:'7',errorScale:'linear'});
 const board={runs:{},city:{[h-1]:{us:0},[h]:{us:0}}};
 const range={start:h,cutoff:h};
 for(const lead of [7,24,48]){
   for(const t of [h-1,h]){
     const net=Array(49).fill(null);
     net[lead]=t===h?50:0;
     board.runs[t-lead]={fc:{net}};
   }
 }
 for(const lead of [7,24,48]){
   const score=(9/scale(lead))**2;
   const [mean]=errorSeries(board,range,lead,true);
   assert.equal(mean.matches,2);
   assert.deepEqual(mean.points.at(-1),[h,score/2]);
   const [hourly]=errorSeries(board,range,lead,false);
   assert.equal(hourly.matches,undefined);
   assert.deepEqual(hourly.points,[[h-1,0],[h,score]]);
   assert.deepEqual(errorSeries(board,range,lead,true)[0].points,mean.points);
 }
});
test('relative errors use only the selected forecast lead and default to seven hours',()=>{
 const board={runs:{},city:{[h]:{us:0},[h+1]:{us:null}}};
 for(const [lead,value] of [[1,0],[7,50],[24,25],[48,0]]){
   const net=Array(49).fill(null);
   net[lead]=value;
   board.runs[h-lead]={fc:{net}};
 }
 assert.deepEqual([1,7,9,24,48].map(scale),[4.2,17.4,19.4,26.7,29.3]);
 assert.deepEqual(penalties(board,'net'),{[h]:(9/17.4)**2});
 assert.deepEqual(penalties(board,'net',24),{[h]:(4.5/26.7)**2});
 assert.deepEqual(penalties(board,'net',48),{[h]:0});
 board.runs[h-48].fc.net[48]=null;
 assert.deepEqual(penalties(board,'net',48),{});
});
test('rolling errors use exactly the last 168 observation hours at each lead',()=>{
 for(const [lead,ref] of [[7,17.4],[24,26.7],[48,29.3]]){
   const board={runs:{},city:{}};
   for(let t=h-168;t<=h;t++){
     board.city[t]={us:0};
     const net=Array(lead+1).fill(null);
     net[lead]=t===h-168?500:t===h?50:0;
     board.runs[t-lead]={fc:{net}};
   }
   delete board.runs[h-lead-2];
   const counts={},mean=weekly(penalties(board,'net',lead),counts);
   assert.equal(counts[h],167);
   assert.equal(mean[h],(9/ref)**2/167);
 }
});
test('log scale positions powers of ten evenly and keeps zero separate',()=>{
 const {Y,grid}=errorLogAxis([0,.001,.1,10],28,189);
 assert.deepEqual(grid,[0,.001,.01,.1,1,10]);
 assert.equal(Y(0),189);
 assert.ok(Y(0)>Y(.001));
 assert.equal(Y(10),28);
 assert.ok(Math.abs(Y(.01)-Y(.1)-(Y(.1)-Y(1)))<1e-10);
 for(const values of [[0],[1],[.05],[8]]){
   const axis=errorLogAxis(values,28,189);
   assert.ok(axis.grid.includes(1));
   assert.ok([...values,...axis.grid].every(v=>axis.Y(v)>=28&&axis.Y(v)<=189));
 }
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
 assert.equal(weekly({1:.1,2:.2,3:0,170:0})[170],0);
 const sparse={};
 assert.deepEqual(weekly({1:0,2:null,3:NaN,168:2,169:4,500:7},sparse),{1:0,168:1,169:3,500:7});
 assert.deepEqual(sparse,{1:1,168:2,169:2,500:1});
});
test('China AQI forecasts are scored against the reported China index',()=>{
 const runs={[h-1]:{fc:{caiyun:[null,50],tianqi:[null,100]}}},city={[h]:{us:20,cn:50}};
 assert.equal(penalties({runs,city},'caiyun',1)[h],0);
 assert.equal(penalties({runs,city},'tianqi',1)[h],(25/4.2)**2);
});
