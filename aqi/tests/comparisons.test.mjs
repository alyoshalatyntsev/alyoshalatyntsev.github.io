import test from 'node:test';
import assert from 'node:assert/strict';
import {iqair,caiyun,collect,HOUR,readIQAir} from '../core/feeds.mjs';
import {merge} from '../core/archive.mjs';
import {penalties} from '../core/errors.mjs';
import {collectedModels,defaultLines} from '../shared.js';

const h=Date.parse('2027-01-01T00:00:00+08:00')/HOUR;
const table=Array.from({length:26},(_,i)=>'<div>'+String(i%24).padStart(2,'0')+':00</div><b>'+(70+i)+'</b><span>6°</span>');
const page=rows=>'<script>Hourly forecast</script><h2>Air quality in Beijing</h2>23:00, Dec 31 Local time '+
  '92 US AQI⁺ <h3>Hourly forecast</h3>Now 92 '+rows.join(' ')+' Daily forecast 01:00 222';

test('only current collector models can appear in the charts, including archive replay and reset',()=>{
  const active=['net','transport','flat','cams','iqair','caiyun','tianqi','w10','w100'];
  const keys=[...active,'astra','astra2','oldwind','fable'];
  const fc=Object.fromEntries(keys.map(id=>[id,[0,1,2]]));
  assert.deepEqual(collectedModels({latest:h,runs:{[h]:{fc}}}),new Set(active));
  assert.deepEqual(collectedModels({runs:{}}),new Set(active));
  assert.deepEqual(defaultLines(),new Set(active.filter(k=>k!=='flat'&&k!=='cams')));
});

test('a provider can miss an issue, disappear after a day and return with a late forecast',()=>{
  const runs={
    [h-24]:{fc:{iqair:[50,51,52]}},
    [h-23]:{fc:{tianqi:[null,65,66]}},
    [h]:{fc:{net:[10,9],iqair:[50,null],caiyun:[null,null],w10:[0,0]}}
  };
  const board={latest:h,runs};
  assert.deepEqual(collectedModels(board),new Set(['net','tianqi','w10']));
  runs[h].fc.iqair=[50,51,52];
  assert.ok(collectedModels(board).has('iqair'));
});

test('IQAir keeps the source reading separate and aligns hour 24 across local New Year',()=>{
  const {sourceHour,observed,values}=iqair(page(table),h);
  assert.equal(sourceHour,h-1);
  assert.equal(observed,92);
  assert.deepEqual(values,Array.from({length:25},(_,i)=>70+i));
  assert.equal(iqair(page(table.filter((_,i)=>i!==12)),h).values[12],null);
  assert.equal(iqair(page(table),h-1).values[0],92);
  assert.throws(()=>iqair(page(table),h+3),/Stale/);
  assert.throws(()=>iqair(page(table.slice(0,5)),h),/Incomplete/);
  assert.throws(()=>iqair(page(table).replace('Beijing','Xi’an'),h),/Missing/);
  assert.throws(()=>iqair('<html>Unavailable</html>',h),/Missing/);
});
test('Caiyun leaves unreported hours blank and validates provider, date and index',()=>{
  const aqi={brandInfo:{brands:[{brandId:'caiyun'}]},pubTime:'2027-01-01T01:00:00+08:00',value:Array(23).fill(60)};
  const data={forecastHourly:{aqi}};
  assert.deepEqual(caiyun(data,h),[null,...Array(23).fill(60),null]);
  aqi.value[5]=555;
  assert.equal(caiyun(data,h)[6],null);
  assert.throws(()=>caiyun(data,h+12),/Stale/);
  aqi.brandInfo.brands=[];
  assert.throws(()=>caiyun(data,h),/Missing/);
});
test('IQAir observations and forecasts survive the rolling index and score only against later city readings',async()=>{
  const fail=async()=>new Response('',{status:503});
  const issue=await collect(h*HOUR,fail,null,async()=>page(table));
  assert.equal(issue.status.IQAir.count,24);
  issue.fc.net=Array(25).fill(100);
  issue.history[h-1]={c0:{pm:50}};
  const board=merge(null,issue);
  assert.equal(board.city[h-1].iqair,92);
  assert.notEqual(board.city[h-1].us,92);
  assert.equal(board.runs[h].fc.iqair[1],71);
  assert.deepEqual(penalties(board,'iqair'),{});
  board.city[h+1]={us:71,iqair:79};
  assert.deepEqual(penalties(board,'iqair'),{[h+1]:0});
  const outage=await collect((h+1)*HOUR,fail,board,async()=>{throw Error('Unavailable')});
  assert.equal(outage.status.IQAir.ok,false);
  assert.equal(outage.fc.iqair,undefined);
  assert.equal(merge(board,outage).runs[h].fc.iqair[1],71);
});

test('prefer the public IQAir China table, falling back only when necessary',async()=>{
  const direct=await readIQAir(h,async()=>new Response(page(table)),assert.fail);
  const alternate=await readIQAir(h,async()=>new Response('Not a forecast'),async()=>page(table));
  assert.equal(direct.site,'iqair.cn');
  assert.equal(alternate.site,'iqair.com');
  assert.deepEqual(direct.values,alternate.values);
  await assert.rejects(readIQAir(h,async()=>new Response('',{status:503}),async()=>''),/HTTP 503/);
});
