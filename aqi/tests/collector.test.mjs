import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectHour} from '../collect.mjs';
import {chartSnapshot} from '../core/chart.mjs';
import {decodeBoard} from '../core/horizon.mjs';

const hour = 3600000;
const start = 499600;
const issue = at => {
  const h = Math.floor(at/hour);
  return {at, h, obsHour:h, count:1, history:{[h]:{c0:{pm:30,cn:42}}},
          grid:{}, ground:{}, analysis:{}, status:{}, fc:{net:Array(25).fill(91)}};
};
const read = file => JSON.parse(readFileSync(file, 'utf8'));

test('the first chart contains 72 hours of AQI history without overlays or map data',()=>{
  const h=start,city={},runs={};
  for(let n=h-120;n<=h;n++){
    city[n]={us:100,cn:95,w100:22};
    runs[n]={at:n*hour,fc:{net:Array(25).fill(100),w100:[22],iqair:[88],transport:[83]}};
  }
  const chart=chartSnapshot({h,city,runs,lines:{a:1},heat:{},drivers:{}});
  assert.equal(chart.origin,h-120);
  assert.equal(Object.keys(chart.runs).length,73);
  assert.equal(Object.keys(chart.city).length,73);
  assert.equal(chart.runs[h-73],undefined);
  assert.equal(chart.runs[h-72].fc.transport[0],83);
  assert.deepEqual(chart.runs[h].fc.net,runs[h].fc.net);
  assert.equal(chart.runs[h].fc.w100,undefined);
  assert.equal(chart.city[h].w100,undefined);
  assert.equal(chart.heat,undefined);
  assert.equal(chart.lines,undefined);
});

test('save one complete forecast, preserve it across outages, and retry the failed hour', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'north-test-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const board = join(dir,'board.json');
  const status = join(dir,'status.json');
  const at = start*hour;
  const first = await collectHour(dir,at,issue);
  assert.equal(first.readBack,true);
  assert.equal((await collectHour(dir,at+50000,assert.fail)).reused,true);
  const old = read(board);
  const chart=join(dir,'chart.json'),firstChart=read(chart);
  assert.deepEqual(firstChart.runs[start].fc.net,old.runs[start].fc.net);
  assert.equal(firstChart.city[start].us,old.city[start].us);
  rmSync(chart);
  await collectHour(dir,at+50000,assert.fail);
  assert.deepEqual(read(chart),firstChart);
  for (const net of [null, [], [1], [...Array(24).fill(42),NaN]]) {
    const failure = await collectHour(dir,at+hour,now=>({...issue(now),fc:{net}}));
    assert.equal(failure.retry,true);
    assert.deepEqual(read(board),old);
    assert.deepEqual(read(chart),firstChart);
    assert.equal(read(status).lastFailure.h,start+1);
    assert.deepEqual(readdirSync(join(dir,'issues')),[start+'.json']);
  }
  await collectHour(dir,at+hour,issue);
  assert.deepEqual(read(status),{last:start+1,lastFailure:null});
  assert.deepEqual(read(board).runs[start],old.runs[start]);
  assert.equal(read(board).runs[start+1].fc.net.length,25);
  assert.equal(read(chart).h,start+1);
  assert.equal((await collectHour(dir,at,assert.fail)).reused,true);
});

test('wrong-hour inputs cannot be written', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'north-test-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  await assert.rejects(collectHour(dir,start*hour,at=>issue(at-hour)),/Unexpected issue/);
  assert.deepEqual(readdirSync(dir),[]);
});

test('the issue and first chart serve both days while Android keeps its 25-entry array across retries',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'aqi-two-days-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const at=start*hour,net=Array.from({length:49},(_,i)=>50+i);
  const full=now=>({...issue(now),status:{IQAir:{ok:false}},fc:{net,transport:net}});
  const board=join(dir,'board.json');
  for(const broken of [net.slice(0,48),[...net,null],net.with(29,null)]){
    assert.ok((await collectHour(dir,at,now=>({...issue(now),fc:{net:broken}}))).retry);
  }
  assert.equal((await collectHour(dir,at,full)).leads,48);
  for(const file of ['chart.json','issues/'+start+'.json']){
    const data=read(join(dir,file));
    assert.deepEqual((data.runs?.[start]??data).fc.net,net);
  }
  const current=()=>read(board).runs[start].fc;
  assert.deepEqual(current().net,net.slice(0,25));
  assert.deepEqual(current().netDay2,net.slice(25));
  assert.deepEqual(current().transport,net);
  await collectHour(dir,at+50000,assert.fail,async()=>({values:net,sourceHour:start,observed:62}));
  assert.deepEqual(read(join(dir,'chart.json')).runs[start].fc.net,net);
  await collectHour(dir,at+hour,issue);
  assert.deepEqual(decodeBoard(read(board)).runs[start].fc,{net,transport:net,iqair:net});
  assert.deepEqual(read(join(dir,'chart.json')).runs[start].fc.net,net);
});

test('recover a missing comparison in the same hour without reissuing any forecast',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'aqi-comparison-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const at=start*hour,board=join(dir,'board.json');
  await collectHour(dir,at,now=>({...issue(now),status:{IQAir:{ok:false}}}));
  const first=read(board),original=join(dir,'issues',start+'.json');
  const immutable=readFileSync(original,'utf8');
  const retry=await collectHour(dir,at+50000,assert.fail,async()=>{throw Error('Missing forecast')});
  assert.equal(retry.reused,true);
  assert.deepEqual(read(board),first);
  const values=Array(25).fill(98),sourceHour=start-1,observed=88,site='iqair.cn';
  const later=await collectHour(dir,at+300000,assert.fail,async()=>({values,sourceHour,observed,site}));
  assert.equal(later.readBack,true);
  assert.equal(later.leads,24);
  const run=read(board).runs[start];
  assert.equal(run.iqairAt,at+300000);
  assert.equal(run.at,at);
  assert.deepEqual(run.fc.net,first.runs[start].fc.net);
  assert.deepEqual(run.fc.iqair,values);
  assert.equal(read(board).city[sourceHour].iqair,observed);
  assert.deepEqual(read(join(dir,'chart.json')).runs[start].fc.iqair,values);
  assert.deepEqual(read(join(dir,'issues',start+'-iqair.json')),{h:start,at:run.iqairAt,sourceHour,observed,site,values});
  assert.equal(readFileSync(original,'utf8'),immutable);
  assert.equal((await collectHour(dir,at+400000,assert.fail,assert.fail)).reused,true);
});

test('automatic checks wait for the reporting window, then save exactly one issue per hour',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'aqi-clock-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const at=start*hour,options={automatic:true};
  await collectHour(dir,at,issue);
  assert.equal((await collectHour(dir,at+hour+19*60000,assert.fail,assert.fail,options)).awaitingReadings,true);
  assert.equal((await collectHour(dir,at+hour+20*60000,issue,assert.fail,options)).readBack,true);
  assert.equal((await collectHour(dir,at+hour+49*60000,assert.fail,assert.fail,options)).reused,true);
  // A missed hour or a manual request always gets an immediate attempt.
  await collectHour(dir,at+3*hour+1000,issue,assert.fail,options);
  await collectHour(dir,at+4*hour+1000,issue);
  const runs=read(join(dir,'board.json')).runs;
  assert.deepEqual(Object.keys(runs).map(Number),[start,start+1,start+3,start+4]);
});

test('a late measurement updates the chart, preserves the issue and permits a later IQAir retry',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'aqi-late-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const at=start*hour,board=join(dir,'board.json'),status=join(dir,'status.json');
  const late=()=>({...issue(at),obsHour:start-1,history:{[start-1]:{c0:{pm:50}}},status:{IQAir:{ok:false}}});
  await collectHour(dir,at,late);
  const raw=join(dir,'issues',start+'.json'),original=readFileSync(raw,'utf8');
  const before=read(board),offline=async()=>{throw Error('offline')};
  const failure=await collectHour(dir,at+1000,assert.fail,offline,{getReadings:offline});
  assert.equal(failure.missing.length,2);
  assert.deepEqual(read(board),before);
  const rows={c0:{pm:59,cn:80},'1001A':{pm:82},b0:{pm:46}};
  const readingsAt=at+25*60000;
  const receipt=await collectHour(dir,readingsAt,assert.fail,offline,{getReadings:async()=>rows});
  assert.equal(receipt.readBack,true);
  assert.equal(read(board).city[start].us,153);
  assert.equal(read(join(dir,'chart.json')).city[start].us,153);
  assert.equal(read(join(dir,'chart.json')).runs[start].obsHour,start-1);
  assert.deepEqual(read(board).lines[start]['1001A'],[82,null]);
  assert.deepEqual(read(join(dir,'issues',start+'-readings.json')),{h:start,at:readingsAt,rows});
  assert.equal(read(board).runs[start].obsHour,start-1);
  assert.equal(read(status).readingsAt,readingsAt);
  const iqairAt=at+40*60000;
  const get=async()=>({values:Array(25).fill(98),sourceHour:start,observed:91,site:'iqair.cn'});
  await collectHour(dir,iqairAt,assert.fail,get,{getReadings:assert.fail});
  assert.deepEqual(read(status),{last:start,lastFailure:null,readingsAt,iqairAt});
  assert.equal(read(board).city[start].iqair,91);
  assert.deepEqual(read(board).runs[start].fc.net,before.runs[start].fc.net);
  assert.equal(readFileSync(raw,'utf8'),original);
  assert.deepEqual(await collectHour(dir,at+47*60000,assert.fail,assert.fail,{getReadings:assert.fail}),{h:start,reused:true});
});
