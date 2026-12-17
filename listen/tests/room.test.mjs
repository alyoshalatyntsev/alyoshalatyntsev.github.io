import test from 'node:test';
import assert from 'node:assert/strict';
import {empty,change,parseLink,position,track,urlFor,time,jamLink,decode} from '../room.mjs';
const a='1'.repeat(20), b='2'.repeat(20);
function item(n) { return {id:String(n).padStart(11,'x'),key:String(n).padStart(20,'0'),type:'youtube',duration:240,title:String(n),by:{name:'Panda',a:1}}; }
const start = () => change(empty(),{op:'add',item:item(1)},1000);
const add = (s,n) => change(s,{op:'add',item:item(n)},2100);
const cast = (s,n,owner,now) => change(s,{op:'cast',item:item(n),who:owner,owner:s.owner,playing:true},now);
test('source links, start times and canonical outgoing URLs',()=>{
  for(const url of ['https://youtu.be/M7lc1UVf-VE?t=1m25s','www.youtube.com/watch?v=M7lc1UVf-VE&start=85','https://music.youtube.com/watch?v=M7lc1UVf-VE#t=85','https://youtube.com/shorts/M7lc1UVf-VE?t=85'])
    assert.deepEqual(parseLink(url),{type:'youtube',id:'M7lc1UVf-VE',pos:85});
  for(const bad of ['javascript:alert(1)','https://www.youtube.com.example.org/watch?v=M7lc1UVf-VE','https://youtube.com@bad.example/watch?v=M7lc1UVf-VE','https://youtube.com/watch?v=cat','https://spotify.link/a/b','https://youtu.be/../../bad'])assert.equal(parseLink(bad),null);
  assert.equal(urlFor(parseLink('spotify:track:1234567890123456789012')),'https://open.spotify.com/track/1234567890123456789012');
  assert.equal(jamLink('https://spotify.link/abcd123'),'https://spotify.link/abcd123');
  assert.equal(jamLink('https://open.spotify.com/socialsession/1234567890123456789012?si=abc123&x=y'),'https://open.spotify.com/socialsession/1234567890123456789012?si=abc123');
  assert.equal(time(3661),'1:01:01');
});
test('interruption saves the playhead exactly once through repeated broadcasts',()=>{
  let s=add(start(),2);
  s=cast(s,3,a,42500);
  assert.deepEqual(s.queue.map(t=>[t.title,t.pos]),[['1',41.5],['2',0]]);
  s=cast(s,3,a,46500); s=cast(s,4,a,60000); s=cast(s,5,b,90000);
  assert.deepEqual(s.past.map(t=>t.title),['4','3']);
  assert.deepEqual(s.queue.map(t=>t.title),['1','2']);
  assert.equal(change(s,{op:'release',owner:a},96000),null);
  s=change(s,{op:'release',owner:b},100000);
  assert.equal(s.current.title,'1');
  assert.equal(position(s,101000),42.5);
  assert.equal(s.queue[0].title,'2');
});
test('paused transport remains paused across a takeover',()=>{
  let s=change(start(),{op:'transport',pos:67.25,playing:false},3000);
  s=cast(s,2,a,90000);
  s=change(s,{op:'release',owner:a},100000);
  assert.equal(position(s,120000),67.25);assert.equal(s.playing,false);
});
test('clear / undo keeps intervening additions, skips duplicate end notifications',()=>{
  let s=add(add(start(),2),3);
  s=change(s,{op:'clear'},3000);s=add(s,4);
  s=change(s,{op:'undo'},4000);
  assert.deepEqual(s.queue.map(t=>t.title),['2','3','4']);
  const end={op:'ended',expect:s.current.key};
  s=change(s,end,241000);
  assert.equal(s.current.title,'2');
  assert.equal(change(s,end,241200),null);
  s=change(s,{op:'previous'},243000);
  assert.equal(s.current.title,'1');assert.equal(s.queue[0].pos,2);
  s=change(s,{op:'next'},244000);assert.equal(s.current.title,'2');assert.equal(s.current.pos,2);
  assert.deepEqual(decode(JSON.stringify(s)),s);
});
test('untrusted state cannot introduce a player URL or external art',()=>{
  assert.equal(track({...item(1),id:'https://bad.example'}),null);
  assert.equal(track({...item(1),type:'track',id:'1234567890123456789012',art:'https://bad.example'}).art,undefined);
  assert.equal(decode('{"current":!').current,null);
  assert.equal(decode('{"current":null,"rev":1,"jam":"javascript:alert(1)"}').jam,'');
});
