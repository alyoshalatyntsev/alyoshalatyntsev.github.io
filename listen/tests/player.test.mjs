import test from 'node:test';
import assert from 'node:assert/strict';
import {Player} from '../player.mjs';

function embed(state,playing) {
  const actions=[];
  const view=Object.create(Player.prototype);
  const current={id:'M7lc1UVf-VE',key:'a',pos:61.5,duration:120};
  Object.assign(view,{
    read:()=>({current,playing,rate:1,at:Date.now()}),
    key:current.key,ready:true,allowed:true,notice:()=>{},
    player:{
      getPlayerState:()=>state,getCurrentTime:()=>0,getPlaybackRate:()=>1,
      seekTo:pos=>actions.push(['seek',pos]),
      cueVideoById:({videoId,startSeconds})=>actions.push(['cue',videoId,startSeconds]),
      pauseVideo:()=>actions.push(['pause'])
    }
  });
  view.sync(true);
  return actions;
}

test('joining a paused room cues the saved position without starting playback',()=>{
  for(const initial of [-1,5])assert.deepEqual(embed(initial,false),[['cue','M7lc1UVf-VE',61.5]]);
  assert.deepEqual(embed(2,false),[['seek',61.5]]);
  assert.deepEqual(embed(1,false),[['pause'],['seek',61.5]]);
});
