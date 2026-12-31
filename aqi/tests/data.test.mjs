import test from 'node:test';
import assert from 'node:assert/strict';
import {latest,readIssue,savedChart,rememberChart,validChart,covers,inputReport} from '../data.js';
import {chartSnapshot} from '../core/chart.mjs';
import {encodeBoard,decodeBoard} from '../core/horizon.mjs';
import {merge} from '../core/archive.mjs';
import {inputCoverage,grids,weather} from '../core/input-coverage.mjs';

const h=Math.floor(Date.now()/3600000),at=h*3600000;
const fc={net:Array(25).fill(101)};
const run={h,at,fc,history:{[h]:{c0:{pm:35.5}}},analysis:{},ground:{},grid:{},status:{}};
const board={h,latest:h,runs:{[h]:{at,fc}},city:{[h]:{us:101}},lines:{}};
const fail=()=>new Response('',{status:503});

function simulate(t,respond){
  const calls=[],cache=new Map();
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    setItem:(k,v)=>cache.set(k,v),getItem:k=>cache.get(k)??null
  }});
  t.after(()=>{
    if(old)Object.defineProperty(globalThis,'localStorage',old);
    else delete globalThis.localStorage;
  });
  t.mock.method(globalThis,'fetch',async url=>{
    const {hostname,pathname}=new URL(url);
    calls.push(pathname);
    return respond(pathname,hostname);
  });
  return {calls,cache};
}

test('the first chart needs a valid issue, real measurement and complete forecast within its horizon',t=>{
  const {cache,calls}=simulate(t,fail);
  const chart=chartSnapshot({...board,runs:{[h]:{at,fc,obsHour:h}}});
  assert.equal(validChart(chart,h),true);
  assert.equal(validChart(chart,h-1),false);
  assert.equal(validChart(chart,h+24),false);
  assert.equal(validChart({...chart,city:{}}),false);
  assert.equal(validChart({...chart,runs:{[h]:{at,obsHour:h,fc:{net:Array(25).fill(null)}}}}),false);
  assert.equal(validChart({...chart,runs:{[h]:{at:at-3600000,obsHour:h,fc}}}),false);
  rememberChart(chart);
  assert.deepEqual(savedChart(),JSON.parse(JSON.stringify(chart)));
  assert.deepEqual(calls,[]);
  cache.set([...cache.keys()][0],'{');
  assert.equal(savedChart(),undefined);
});

test('a slower download cannot undo late readings or IQAir changes',async t=>{
  const first={...board,runs:{[h]:{at,fc,obsHour:h}}};
  const newer={...first,runs:{[h]:{...first.runs[h],readingsAt:at+10,iqairAt:at+20}}};
  assert.equal(covers(first,newer),false);
  assert.equal(covers(newer,first),true);
  assert.equal(covers({h:h-1},newer),false);
  let requests=0;
  simulate(t,path=>Response.json(path.endsWith('board.json')?(++requests===1?first:newer):{last:h}));
  const result=await latest(null,chartSnapshot(newer));
  assert.deepEqual(result.board,newer);
  assert.equal(requests,2);
});

test('two-day curves survive the initial chart, full response and offline cache, with the right expiry',async t=>{
  const net=Array.from({length:49},(_,i)=>101+i);
  const full={...board,runs:{[h]:{at,obsHour:h,fc:{net}}}};
  const packed=encodeBoard(full);
  const chart=chartSnapshot(full);
  assert.equal(validChart(chart,h+47),true);
  assert.equal(validChart(chart,h+48),false);
  const broken=structuredClone(packed);
  broken.runs[h].fc.netDay2.pop();
  assert.throws(()=>decodeBoard(broken));
  let online=true;
  simulate(t,path=>online&&path.endsWith('board.json')?Response.json(packed):fail());
  assert.deepEqual((await latest()).board,full);
  online=false;
  assert.deepEqual((await latest()).board,full);
  rememberChart(chart);
  assert.deepEqual(savedChart().runs[h].fc.net,net);
});

test('forecasts load independently of the detailed map file or status file',async t=>{
  const {calls}=simulate(t,path=>path.endsWith('board.json')?Response.json(board):fail());
  const loaded=await latest();
  assert.deepEqual(loaded.board,board);
  assert.ok(calls.every(path=>!path.includes('issues/')));
  await assert.rejects(readIssue(h));
  assert.deepEqual(loaded.board.runs[h].fc,fc);
});

test('if both GitHub hosts fail, reconstruct the current forecast from a dated public issue',async t=>{
  simulate(t,(path,host)=>host==='cdn.jsdelivr.net'&&path.endsWith('/issues/'+h+'.json')?Response.json(run):fail());
  const result=await latest();
  assert.equal(result.backup,'mirror');
  assert.equal(result.board.h,h);
  assert.equal(result.board.city[h].us,101);
  assert.deepEqual(result.board.runs[h].fc,fc);
  assert.deepEqual(result.issue,run);
});

test('use a previously verified forecast across reloads and reject it once the horizon ends',async t=>{
  let online=true;
  const {cache}=simulate(t,path=>online&&path.endsWith('board.json')?Response.json(board):fail());
  await latest();
  online=false;
  const fallback=await latest();
  assert.equal(fallback.backup,'saved');
  assert.deepEqual(fallback.board,board);
  const old=h-24;
  cache.set([...cache.keys()][0],JSON.stringify({...board,h:old,latest:old,runs:{[old]:{at:old*3600000,fc}}}));
  await assert.rejects(latest(),/No current/);
});

test('reject incomplete forecasts and wrong-hour issues',async t=>{
  const broken={...board,runs:{[h]:{at,fc:{net:[101]}}}};
  simulate(t,path=>Response.json(path.endsWith('board.json')?broken:{...run,h:h-3}));
  await assert.rejects(latest(),/No current/);
});

test('discover a separately captured IQAir comparison even when the issue hour has not changed',async t=>{
  const iqairAt=at+1200000;
  const extended={...board,runs:{[h]:{at,iqairAt,fc:{...fc,iqair:Array(25).fill(82)}}}};
  const {calls}=simulate(t,path=>Response.json(path.endsWith('board.json')?extended:{last:h,iqairAt}));
  const result=await latest(board);
  assert.deepEqual(result.board,extended);
  assert.equal(calls.filter(p=>p.endsWith('board.json')).length,1);
  assert.equal((await latest(result.board)).board,result.board);
  assert.equal(calls.filter(p=>p.endsWith('board.json')).length,1);
});

test('a late measurement refreshes an already open chart without a new issue',async t=>{
  const readingsAt=at+1800000,iqairAt=at+900000;
  const before={...board,runs:{[h]:{at,fc,iqairAt}},city:{}};
  const updated={...board,runs:{[h]:{at,fc,iqairAt,readingsAt}}};
  const {calls}=simulate(t,(path,host)=>{
    if(path.endsWith('status.json'))return Response.json({last:h,iqairAt,readingsAt});
    return Response.json(host==='api.github.com'?updated:before);
  });
  const result=await latest(before);
  assert.deepEqual(result.board,updated);
  assert.equal((await latest(updated)).board,updated);
  assert.equal(calls.filter(p=>p.endsWith('board.json')).length,2);
});

test('only the current chart carries the missing input list and late IQAir is excluded',()=>{
  const status={'Weather · profiles':{ok:false,reason:'Timeout'},'CAMS · Beijing':{ok:true},
    IQAir:{ok:false,reason:'HTTP 503'},'FIRMS · MODIS':{ok:true,count:0}};
  const old=merge(null,{...run,h:h-1,at:at-3600000,status});
  const board=merge(old,{...run,status});
  const chart=chartSnapshot(board),current=chart.runs[h];
  assert.equal(chart.runs[h-1].inputs,undefined);
  const profiles=['Weather profiles','Request timed out','Profiles missing for 13 of 13 cities. Standard weather forecasts complete for 0 of 59 cities.'];
  assert.deepEqual(inputReport(current),{count:2,label:'2 of 4 inputs missing',
    items:[profiles,['IQAir','HTTP 503','1 of 2 external US AQI forecasts affected.']]});
  current.iqairAt=at+300000;
  assert.deepEqual(inputReport(current),{count:1,label:'1 of 4 inputs missing',
    items:[profiles]});
  assert.deepEqual(inputReport(current,status),inputReport(current));
  assert.equal(inputReport({failed:1,iqairAt:at}).count,0);
  assert.equal(inputReport({failed:2,iqairAt:at}).label,'1 input missing');
  assert.equal(inputReport({failed:0,mode:'partial'}).count,0);
});

test('profile failures distinguish the separate standard weather coverage and partial grids',()=>{
  const values=Object.fromEntries(Object.values(weather).map(k=>[k,Array(25).fill(0)]));
  const grid=Object.fromEntries(Object.values(grids).flat().map(id=>[id,values]));
  const status={'Weather · profiles':{ok:false,reason:'Timeout'}};
  const report=()=>inputReport({failed:1},status,inputCoverage({status,grid})).items[0][2];
  assert.equal(report(),'Profiles missing for 13 of 13 cities. Standard weather forecasts complete for 59 of 59 cities.');
  grid.c0={...values,w100:[null,...Array(24).fill(2)]};
  assert.match(report(),/58 of 59 cities/);
  delete grid.c3;
  assert.match(report(),/57 of 59 cities/);
});

test('failed sources use their own locations or source groups and separate satellite windows',()=>{
  const failed=['Weather · region A','CAMS · Beijing','CAMS · region B','Traffic · Beijing','Traffic · Tianjin',
    'Airport observations','Caiyun','FIRMS · NOAA-20','FIRMS weekly · MODIS','FIRMS weekly · NOAA-21',
    'china_cities 20261230','china_sites 20261231','beijing_all 20261231','beijing_extra 20261231','Other source'];
  const ok=['Traffic · Baoding','Traffic · Shijiazhuang','Traffic · Tangshan','Traffic · Langfang','2345 Tianqi',
    'FIRMS · NOAA-21','FIRMS · MODIS','FIRMS weekly · NOAA-20'];
  const status=Object.fromEntries([...failed,...ok].map(k=>[k,{ok:ok.includes(k)}]));
  const issue={...run,status},coverage=inputCoverage(issue);
  const summary=merge(null,issue).runs[h];
  const items=inputReport(summary,status,coverage).items;
  assert.deepEqual(items,inputReport(summary).items);
  assert.equal(items.length,failed.length);
  assert.deepEqual(items.map(item=>item[2].match(/\d+ of \d+/)?.[0]),[
    '29 of 59','1 of 59','29 of 59','2 of 6','2 of 6','18 of 18','1 of 2','1 of 3','2 of 3','2 of 3',
    '59 of 59','270 of 270','35 of 35','35 of 35','1 of 23'
  ]);
  assert.match(items[5][2],/airports/);
  assert.match(items[7][2],/daily satellite/);
  assert.match(items[8][2],/weekly satellite/);
});

test('an older issue uses the same download for map and input details, with retry on failure',async t=>{
  let online=false;
  const {calls}=simulate(t,()=>online?Response.json({...run,status:{IQAir:{ok:false,reason:'HTTP 503'}}}):fail());
  await assert.rejects(readIssue(h));
  online=true;
  const start=calls.length;
  const [detail,map]=await Promise.all([readIssue(h),readIssue(h)]);
  assert.equal(calls.length-start,1);
  assert.equal(detail,map);
  assert.equal(inputReport({failed:1},detail.status).label,'1 of 1 inputs missing');
});
