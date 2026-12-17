import test from 'node:test';
import assert from 'node:assert/strict';
import {change,empty,decode,position,track,urlFor} from '../room.mjs';
import {identity,stereo} from '../channel.mjs';
import {captureAudio} from '../sources.mjs';

const a='1'.repeat(20),b='2'.repeat(20);
const song={type:'youtube',id:'M7lc1UVf-VE',key:'3'.repeat(20),duration:300};
const live=key=>({type:'live',id:key,key,pub:'A'.repeat(87)+'=',by:{a:1,name:'Panda'}});
const take=(s,who,at)=>change(s,{op:'cast',item:live(who),owner:s.owner,who,playing:true},at);

test('live sources cannot be injected into the playable queue, history or external links',()=>{
  assert.equal(urlFor(live(a)),'');
  assert.equal(change(empty(),{op:'add',item:live(a)},100),null);
  assert.equal(track({...live(a),pub:'bad'}),null);
  const unsafe={...empty(),queue:[live(b)],past:[live(a)],cleared:[live(b)]};
  assert.deepEqual(decode(JSON.stringify(unsafe)),empty());
  const clean=track({...live(a),title:'Secret tab',art:'https://bad.example',author:'Screen'});
  assert.equal(clean.title,'Live audio');
  assert(!clean.author && !clean.art);
});

test('mute, unmute, takeover and stop preserve one suspended track and never archive live audio',()=>{
  let s=change(empty(),{op:'add',item:song},1000);
  s=take(s,a,62500);
  assert.equal(s.queue[0].pos,61.5);
  assert.equal(change(s,{op:'liveMute',owner:b,muted:true},64000),null);
  s=change(s,{op:'liveMute',owner:a,muted:true},66000);
  assert.equal(position(s,70000),3.5);
  s=change(s,{op:'liveMute',owner:a,muted:false},70000);
  assert.equal(position(s,71000),4.5);
  s=take(s,b,74000);
  assert.deepEqual(s.past,[]);
  assert.equal(s.queue.length,1);
  assert.equal(change(s,{op:'release',owner:a},75000),null);
  s=change(decode(JSON.stringify(s)),{op:'release',owner:b},80000);
  assert.equal(position(s,81000),62.5);
  assert.equal(s.current.id,song.id);
  assert.equal(s.playing,true);
  assert.deepEqual(s.past,[]);
});

test('sharing only forwards one live audio track and stops any video, including audio-less selections',async t=>{
  const source=kind=>({kind,readyState:'live',stop(){this.readyState='ended';},getSettings(){return {displaySurface:'browser'};}});
  const video=source('video'),audio=source('audio'),extra=source('audio');
  let streams=[video,audio,extra];
  const api={
    getDisplayMedia:async options=>{
      assert.equal(options.selfBrowserSurface,'exclude');
      assert.equal(options.systemAudio,'include');
      assert.equal(options.audio.suppressLocalAudioPlayback,false);
      return {
        getVideoTracks:()=>streams.filter(t=>t.kind==='video'),
        getAudioTracks:()=>streams.filter(t=>t.kind==='audio'),
        getTracks:()=>streams
      };
    }
  };
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:api}});
  t.after(()=>{if(descriptor)Object.defineProperty(globalThis,'navigator',descriptor);else delete globalThis.navigator;});
  const capture=await captureAudio();
  assert.deepEqual(capture,{track:audio,surface:'browser'});
  assert.equal(video.readyState,'ended');
  assert.equal(extra.readyState,'ended');
  assert.equal(audio.readyState,'live');
  streams=[source('video')];
  await assert.rejects(captureAudio(),/No sound/);
  assert.equal(streams[0].readyState,'ended');
});

test('peer keys are unique and non-exportable, stereo audio is negotiated once',async()=>{
  const [x,y]=await Promise.all([identity(),identity()]);
  assert.notEqual(x.pub,y.pub);
  assert.equal(x.privateKey.extractable,false);
  assert(track({...live(a),pub:x.pub}));
  const offer='m=audio 1 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\n';
  assert.match(stereo(offer),/;stereo=1;/);
  assert.equal(stereo(stereo(offer)),stereo(offer));
});
