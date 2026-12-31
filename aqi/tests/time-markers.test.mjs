import test from 'node:test';
import assert from 'node:assert/strict';
import {timeMarkers} from '../core/time-markers.mjs';
import {forecastAxis} from '../forecast-axis.js';

const cutoff=Date.parse('2026-12-30T23:00:00+08:00')/3600000;
const frame={start:cutoff-72,cutoff,end:cutoff+24,width:1100,left:40,right:1000,top:28,bottom:200};
const x=(svg,id)=>Number(svg.match(new RegExp('data-marker="'+id+'"[^>]*><line x1="([^"]+)"'))?.[1]);

test('switching between 7, 24 and 48 hours changes the highlighted forecast without moving the time axis',()=>{
  const range={start:cutoff-72,cutoff,end:cutoff+48};
  for(const width of [292,362,1270]){
    const full=forecastAxis(range,width,230);
    for(const n of [7,24,36]){
      const short=forecastAxis({...range,forecastEnd:cutoff+n},width,230);
      assert.deepEqual(short.frame,full.frame);
      assert.equal(short.labels,full.labels);
      assert.equal(short.X(cutoff),full.X(cutoff));
      const shaded=axis=>Number(axis.shade.match(/width="([^"]+)"/)[1]);
      assert.ok(Math.abs(shaded(short)/shaded(full)-n/48)<1e-10);
    }
  }
});

test('AQI and error plots share the same time scale when either handle or the horizon moves',()=>{
  for(const width of [292,1270]){
    for(const [start,to,horizon] of [[cutoff-72,cutoff,24],[cutoff-12,cutoff,7],[cutoff-12,cutoff-11,4]]){
      const range={start,cutoff:to,end:to+24,forecastEnd:to+horizon};
      const axes=[243,195,242].map(bottom=>forecastAxis(range,width,bottom));
      for(const axis of axes){
        assert.equal(axis.X(start),axis.left);
        assert.equal(axis.X(range.end),axis.right);
        assert.equal(axis.X(to),axes[0].X(to));
        assert.equal(x(timeMarkers(axis.frame,to+1),'cutoff'),axis.X(to));
        assert.equal(x(timeMarkers(axis.frame,to+1),'now'),axis.X(to+1));
        assert.equal(axis.labels.replace(/y="\d+"| \d+v5/g,''),axes[0].labels.replace(/y="\d+"| \d+v5/g,''));
      }
    }
  }
});

test('the cutoff stays on the issue hour as the clock advances across Beijing midnight',()=>{
  const svg=timeMarkers(frame,cutoff+1.5);
  assert.match(svg,/>Cutoff 23:00</);
  assert.match(svg,/>Now 00:30</);
  assert.equal(x(svg,'cutoff'),760);
  assert.equal(x(svg,'now'),775);
  const later=timeMarkers(frame,cutoff+2);
  assert.equal(x(later,'cutoff'),760);
  assert.equal(x(later,'now'),780);
});

test('both labels survive coincident times and stay apart at narrow chart edges',()=>{
  for(const cursor of [cutoff-71,cutoff,cutoff+23]){
    const svg=timeMarkers({...frame,cutoff:cursor,width:270,right:257},cursor);
    assert.equal(x(svg,'now'),x(svg,'cutoff'));
    const centers=[...svg.matchAll(/<text x="([^"]+)"/g)].map(m=>Number(m[1]));
    assert.equal(centers.length,2);
    assert.ok(centers[0]>=45&&centers[1]<=225&&centers[1]-centers[0]>=90);
    assert.match(svg,/stroke-dasharray/);
  }
});

test('the clock disappears outside the window, while the cutoff remains visible',()=>{
  for(const now of [frame.start-1,frame.end+0.001]){
    const svg=timeMarkers(frame,now);
    assert.doesNotMatch(svg,/data-marker="now"/);
    assert.equal(x(svg,'cutoff'),760);
  }
  assert.equal(x(timeMarkers(frame,frame.end),'now'),frame.right);
});
