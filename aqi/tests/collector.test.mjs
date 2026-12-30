import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectHour} from '../collect.mjs';

const hour = 3600000;
const start = 499600;
const issue = at => {
  const h = Math.floor(at/hour);
  return {at, h, obsHour:h, count:1, history:{[h]:{c0:{pm:30,cn:42}}},
          grid:{}, ground:{}, analysis:{}, status:{}, fc:{net:Array(25).fill(91)}};
};
const read = file => JSON.parse(readFileSync(file, 'utf8'));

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
  for (const net of [null, [], [1], [...Array(24).fill(42),NaN]]) {
    const failure = await collectHour(dir,at+hour,now=>({...issue(now),fc:{net}}));
    assert.equal(failure.retry,true);
    assert.deepEqual(read(board),old);
    assert.equal(read(status).lastFailure.h,start+1);
    assert.deepEqual(readdirSync(join(dir,'issues')),[start+'.json']);
  }
  await collectHour(dir,at+hour,issue);
  assert.deepEqual(read(status),{last:start+1,lastFailure:null});
  assert.deepEqual(read(board).runs[start],old.runs[start]);
  assert.equal(read(board).runs[start+1].fc.net.length,25);
  assert.equal((await collectHour(dir,at,assert.fail)).reused,true);
});

test('wrong-hour inputs cannot be written', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'north-test-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  await assert.rejects(collectHour(dir,start*hour,at=>issue(at-hour)),/Unexpected issue/);
  assert.deepEqual(readdirSync(dir),[]);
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
  assert.deepEqual(read(join(dir,'issues',start+'-iqair.json')),{h:start,at:run.iqairAt,sourceHour,observed,site,values});
  assert.equal(readFileSync(original,'utf8'),immutable);
  assert.equal((await collectHour(dir,at+400000,assert.fail,assert.fail)).reused,true);
});
