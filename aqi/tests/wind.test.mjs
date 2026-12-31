import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cellsAt,windsAt,compareHours,voronoi,mixingHeight} from '../core/wind.mjs';
import {readGrid} from '../core/feeds.mjs';
import {us} from '../core/model.mjs';
import {PLACES} from '../core/places.mjs';

const h=499613;
const row=v=>Array.from({length:49},(_,i)=>v+i);
const city={w10:row(1),dir10:row(100),w100:row(2),dir:row(270),w850:row(8),d850:row(0),pm:row(45)};
const issue={
 h,fc:{net:row(72)},pmfc:row(20),grid:{c0:city,c1:city},
 history:{[h-1]:{c0:{pm:50},b11:{pm:70}},[h]:{c0:{pm:0},c1:{pm:45},c2:{pm:null}}},
 winds:{[h-1]:{c0:[2,0,1,135,8,212]}},
 ground:{[h]:{ZBAA:{wind:3,bearing:0,lat:40,lon:116}},[h+1]:{ZBAA:{wind:5,bearing:90,lat:40,lon:116}}}
};
test('measured colours never borrow future concentrations, or missing coordinates',()=>{
 assert.deepEqual(cellsAt(issue,h-1).map(p=>p.aqi),[us(50)]);
 assert.deepEqual(cellsAt(issue,h).map(p=>[p.source,p.aqi]),[['Measured',0],['Measured',us(45)]]);
 assert.deepEqual(cellsAt(issue,h-3),[]);
});
test('future Beijing uses the saved Astra 3 lead, other cities use hourly CAMS',()=>{
 for(let t=1;t<=48;t++){
   const [beijing,other]=cellsAt(issue,h+t);
   assert.equal(beijing.aqi,issue.fc.net[t]);assert.equal(beijing.source,'Astra 3');
   assert.equal(other.aqi,us(city.pm[t]));assert.equal(other.source,'CAMS');
 }
 assert.deepEqual(cellsAt(issue,h+49),[]);
});
test('surface, 100 m and pressure-level wind pairs use the correct hour and bearing',()=>{
 for(const [key,direction,wind,bearing] of [['w10','dir10',1,135],['w100','dir',2,0],['w850','d850',8,212]]){
   const past=windsAt(issue,h-1,key)[0];
   assert.equal(past.wind,wind);assert.equal(past.bearing,bearing);
   for(let t=0;t<=48;t++){
     const now=windsAt(issue,h+t,key)[0];
     assert.equal(now.wind,city[key][t]);assert.equal(now.bearing,city[direction][t]);
   }
 }
 assert.equal(windsAt(issue,h,'airport')[0].bearing,0);
 assert.deepEqual(windsAt(issue,h+1,'airport'),[]);
});
test('early issues prefer their own saved winds and supplement only absent levels',()=>{
 const old={...issue,winds:{[h-1]:{c0:[2,0]}}};
 const earlier={[h-1]:{c0:[3,100,1,230,9,180]}};
 assert.equal(windsAt(old,h-1,'w100',earlier)[0].bearing,0);
 assert.equal(windsAt(old,h-1,'w10',earlier)[0].bearing,230);
 assert.deepEqual(windsAt(old,h-1,'w850'),[]);
});
test('the collector includes all 24 prior hours at non-central sites',()=>{
 const s={h,grid:{},analysis:{}};
 const hourly={time:Array.from({length:51},(_,i)=>(h-25+i)*3600)};
 for(const [i,name] of ['100m','10m','850hPa'].entries()){
   hourly['wind_speed_'+name]=Array(51).fill(i+1);
   hourly['wind_direction_'+name]=Array(51).fill(i*90);
 }
 readGrid({latitude:PLACES.c1[1],longitude:PLACES.c1[2],hourly},s,['c1'],'weather');
 assert.equal(Object.keys(s.winds).length,25);
 assert.deepEqual(s.winds[h-24].c1,[1,0,2,90,3,180,null]);
 assert.equal(s.winds[h+1],undefined);
});
test('mixing heights use prior analyses and the correct future lead at each site',()=>{
 const s={...issue,analysis:{[h-1]:{pbl:145}},grid:{c0:{pbl:row(240)},c1:{pbl:row(300)}}};
 assert.equal(mixingHeight(s,h-1),145);
 assert.equal(mixingHeight(s,h-1,'c1'),null);
 s.winds={[h-1]:{c1:[2,60,1,90,3,80,440]}};
 assert.equal(mixingHeight(s,h-1,'c1'),440);
 assert.equal(mixingHeight(s,h),240);
 assert.equal(mixingHeight(s,h+24),264);
 assert.equal(mixingHeight(s,h+7,'c1'),307);
 assert.equal(mixingHeight(s,h+48),288);
 assert.equal(mixingHeight(s,h+49),null);
});
test('comparison always includes the chosen hour and stays inside the window',()=>{
 for(const step of [1,3,6,12,24]){
   assert.deepEqual(compareHours(0,step),[-step,0,step]);
   assert.deepEqual(compareHours(24,step,24),[24-step,24]);
   for(let t=-24;t<=48;t++){
     const hours=compareHours(t,step);
     assert.ok(hours.includes(t));assert.ok(hours.every(h=>h>=-24&&h<=48));
     assert.ok(hours.every((h,i)=>!i||h-hours[i-1]===step));
     assert.equal(new Set(hours).size,hours.length);
   }
 }
});
test('Voronoi cells tile the viewport without overlapping and respect nearest-site bisectors',()=>{
 const sites=[{x:0,y:0},{x:25,y:10},{x:90,y:70},{x:70,y:20},{x:48,y:70}];
 const polygons=voronoi(sites,100);
 let area=0;
 polygons.forEach((poly,i)=>{
   poly.forEach(([x,y],j)=>{
     const [a,b]=poly[(j+1)%poly.length];
     area+=(x*b-a*y)/2;
     const dist=p=>Math.hypot(x-p.x,y-p.y);
     assert.ok(sites.every(site=>dist(sites[i])<=dist(site)+1e-8));
   });
 });
 assert.ok(Math.abs(area-10000)<1e-6);
});
