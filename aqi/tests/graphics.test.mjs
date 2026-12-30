import test from 'node:test';
import assert from 'node:assert/strict';
import {readGrid,fires} from '../core/feeds.mjs';
import {heatSummary,passTime,drivers,failedFeeds} from '../core/graphics.mjs';

const hour=3600000,at=Date.parse('2026-12-30T13:36+08:00'),h=Math.floor(at/hour);
test('keep surface weather and earlier wind directions separate from forward hourly runs',()=>{
 const s={h,grid:{},analysis:{}};
 readGrid({latitude:39.9,longitude:116.4,hourly:{
   time:[h-2,h-1,h,h+1].map(t=>t*3600),wind_speed_100m:[2,3,4,5],
   wind_direction_100m:[0,270,180,90],relative_humidity_2m:[20,15,12,10],
   boundary_layer_height:[300,400,500,700]
 }},s,['c0'],'weather');
 assert.deepEqual(s.winds[h-2].c0,[2,0]);
 assert.deepEqual(s.winds[h].c0,[4,180]);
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
   '48,120,21,327,2111,2026-12-29,nominal,N',s,'J1');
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
