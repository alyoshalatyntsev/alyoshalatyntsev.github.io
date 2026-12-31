import test from 'node:test';
import assert from 'node:assert/strict';
import {us,predict} from '../core/model.mjs';
import {tianqi,readCSV,readLateMeasurements,finish,epoch,bjt} from '../core/feeds.mjs';
import {merge,publish,gzip,gunzip} from '../core/archive.mjs';
import fs from 'node:fs';
const at=Date.parse('2026-12-30T00:36:00+08:00'),h=epoch(at);
const series=x=>Array(25).fill(x);
function example(hour=h){
  const grid={c0:{pm:series(32),w100:series(6),dir:series(0),w10:series(3),dir10:series(0),pbl:series(560)}};
  const now={c0:{pm:38,cn:60},c1:{pm:7}};
  return finish({h:hour,at:hour*3600000,history:{[hour]:now},grid,analysis:{},ground:{},status:{},fc:{}},null);
}
test('EPA concentration cutoffs, truncation and missing values',()=>{
  assert.deepEqual([null,NaN,-1,0,9,9.09,9.1,35.4,35.5,55.4,125.4,225.4,325.4,500].map(us),[null,null,null,0,50,50,51,100,101,150,200,300,500,500]);
});
test('China Standard Time and no future readings',()=>{
  assert.equal(bjt(h),'2026-12-30T00');
  const s={h,history:{}};
  readCSV('date,hour,type,\u5317\u4eac,\u5929\u6d25\n20261230,0,PM2.5,12,\n20261230,1,PM2.5,1000,1\n20261230,0,CO,0.61,0',s,'city','20261230');
  assert.deepEqual(s.history,{[h]:{c0:{pm:12,co:.61},c2:{co:0}}});
});
test('Tianqi midnight alignment preserves missing and zero placeholders',()=>{
  const vals=Array.from({length:48},(_,i)=>i);
  const a=tianqi('hoursTxt48='+JSON.stringify(vals.map(i=>''+((i+23)%24)))+'; hoursData48='+JSON.stringify(vals),h);
  assert.equal(a[0],1);assert.equal(a[24],25);
  assert.equal(a[46],47);assert.equal(a[47],null);assert.equal(a[48],null);
});
test('24 independent hourly leads, no look-ahead and northerly source geometry',()=>{
  const s=example(),input={h,now:s.history[h],grid:s.grid,past:{}},a=predict(input);
  assert.equal(a.net.length,25);assert.equal(a.net[0],38);
  assert.ok(a.detail[1].y>0);assert.equal(a.detail[1].x,0);
  assert.ok(a.net.every(Number.isFinite));
  input.past[h+1]={c0:{pm:500}};
  assert.deepEqual(predict(input),a);
  assert.equal(predict({...input,age:4}),null);
  assert.equal(predict({...input,now:{}}),null);
});
test('loss of central weather prevents an issuance',()=>{
 const s=example();s.grid={};s.fc={};finish(s);assert.equal(s.mode,'weather missing');assert.equal(s.fc.net,undefined);
});
test('Astra 3 traces day two with fresh winds and weather, preserving every first-day forecast',()=>{
  const s=example(),now=s.history[h],g=s.grid.c0;
  const predictNow=()=>predict({h,now,grid:s.grid,past:{[h+30]:{c0:{pm:600}}}});
  const original=predictNow();
  for(const key in g)g[key]=Array(49).fill(g[key][0]);
  const calm=predictNow();
  assert.deepEqual(calm.net.slice(0,25),original.net);
  assert.deepEqual(calm.transport.slice(0,25),original.transport);
  assert.equal(calm.net.length,49);assert.equal(calm.detail.length,49);
  assert.equal(calm.detail[48].y,2*calm.detail[24].y);
  for(const k of ['dir','dir10'])g[k].fill(180,25);
  g.pm.fill(102,25);
  const reversed=predictNow();
  assert.deepEqual(reversed.net.slice(0,25),original.net);
  assert.notEqual(reversed.net[48],calm.net[48]);
  assert.equal(Math.abs(reversed.detail[48].y),0);
  assert.ok(reversed.net.every(Number.isFinite));
  assert.equal(reversed.detail[48].inputs.north,-calm.detail[24].inputs.north);
  g.rain=Array(49).fill(0);g.rain[1]=5;
  const wet=predictNow();
  assert.ok(wet.detail[24].inputs.rain>0);
  assert.equal(wet.detail[25].inputs.rain,0);
  assert.equal(wet.net[48],reversed.net[48]);
  g.dir[48]=null;
  assert.equal(predictNow().net.length,25);
  g.dir[48]=180;g.w100.fill(null,25,31);
  assert.equal(predictNow().net.length,25);
});
test('rolling data do not manufacture forecasts for missing hours or change issued curves',()=>{
 const a=example(),b=example(h+2);
 b.history[h]={c0:{pm:18,cn:38}};
 const first=merge(null,a),second=merge(first,b);
 assert.deepEqual(first.runs[h].fc,second.runs[h].fc);assert.equal(second.runs[h+1],undefined);
 assert.equal(second.city[h].pm,18);
});
test('storage compression round trip',async()=>{
 const x=example();assert.deepEqual(await gunzip(new Response(await gzip(x)).body),JSON.parse(JSON.stringify(x)));
});
test('competing invocations, retries and failed optional feeds preserve one issue per hour',async()=>{
 const map=new Map();
 const store={async get(k){return map.get(k)},async put(k,data,tag){
   const old=map.get(k);if(tag==='new'&&old||tag&&tag!=='new'&&old?.tag!==tag)return false;
   map.set(k,{data,tag:(old?.tag||0)+1});return true;
 }};
 const failure=await publish(store,at,async()=>({...example(),fc:{},mode:'missing'}));
 assert.equal(failure.retry,true);assert.equal(map.size,1);
 await Promise.all([publish(store,at,async()=>example()),publish(store,at,async()=>example())]);
 assert.equal(map.size,3);assert.equal(map.get('issues/'+h).tag,1);
 const result=await publish(store,at,()=>assert.fail('Refetched'));
 assert.ok(result.reused);assert.equal(map.get('rolling').data.h,h);
});
test('archive results match every eligible row for every horizon',()=>{
 const replay=JSON.parse(fs.readFileSync('replay.json')),ref=JSON.parse(fs.readFileSync('results.json'));
 const city=new Map(replay.map(r=>[r.h,us(r.pm)]));
 for(const {lead,n,metrics} of ref.scores){
   const paired=replay.filter(r=>city.has(r.h+lead)&&ref.models.every(m=>Number.isFinite(r.fc[m]?.[lead])));
   assert.equal(paired.length,n);
   for(const m of ref.models){
     const error=paired.reduce((sum,r)=>sum+Math.abs(r.fc[m][lead]-city.get(r.h+lead)),0)/n;
     assert.ok(Math.abs(error-metrics[m].mae)<.00501);
   }
 }
});

test('late measurements use the Beijing date and require a city reading for this exact hour',async()=>{
  let stationRequests=0;
  let time=1;
  const load=async url=>{
    assert.match(url,/_20261230\.csv$/);
    if(url.includes('china_cities'))return new Response('date,hour,type,北京\n20261230,'+time+',PM2.5,50');
    stationRequests++;
    if(url.includes('china_sites'))return new Response('date,hour,type,1001A\n20261230,0,PM2.5,55');
    return new Response('',{status:503});
  };
  await assert.rejects(readLateMeasurements(h,load));
  assert.equal(stationRequests,0);
  time=0;
  assert.deepEqual(await readLateMeasurements(h,load),{c0:{pm:50},'1001A':{pm:55}});
  assert.equal(stationRequests,3);
});
