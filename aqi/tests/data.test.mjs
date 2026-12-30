import test from 'node:test';
import assert from 'node:assert/strict';
import {latest,readIssue} from '../data.js';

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
