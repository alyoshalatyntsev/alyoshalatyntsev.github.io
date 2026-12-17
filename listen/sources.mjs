import {connected,tab,now,pairMac} from './sync.mjs';
import {token,person,mediaKey,position,track,clamp} from './room.mjs';

export class Broadcast {
  constructor(hooks) {
    Object.assign(this,hooks);
    this.mode='';
    this.extension=false;
    this.hasRoom=false;
    this.last=null;
    window.addEventListener('message',e=>{
      if(e.origin!==location.origin || e.source!==window || e.data?.from!=='listen-extension')return;
      const {type,item}=e.data;
      if(type==='ready'){this.extension=true;this.ready?.();return;}
      if(this.mode!=='youtube')return;
      this.touched=Date.now();
      if(type==='ad'){
        const s=this.read();
        if(s.owner===tab && s.playing)this.sample({...s.current,pos:position(s,now()),playing:false,rate:s.rate});
        return;
      }
      if(type==='sample') this.sample(item);
      if(type==='waiting') {
        if(!this.hasRoom)this.info('Play a video in another YouTube tab.');
      }
      if(type==='closed')this.stop('YouTube tab closed.');
    });
    this.send('hello');
    addEventListener('pagehide',()=>this.shutdown());
  }
  send(action,extra={}) {
    window.postMessage({from:'listen-room',action,...extra},location.origin);
  }
  start(mode,jam='') {
    if(!connected())return;
    this.shutdown();
    this.mode=mode; this.jam=jam;
    this.last=null;this.touched=Date.now();
    this.onChange();
    if(mode==='youtube') {
      this.info('Looking for a playing YouTube tab…');
      this.send('start');
      this.timer=setInterval(()=>{
        if(Date.now()-this.touched>20000) this.stop('YouTube connection lost.');
        else this.send('ping');
      },4500);
    } else {
      this.info('Allow sharing in Listen Broadcast, then play a song in Spotify.');
      const pair=pairMac(item=>{if(this.mode==='spotify')this.sample(item);},
        ()=>{if(this.mode==='spotify') this.stop('Spotify helper disconnected.');});
      this.pair=pair;
      location.href=pair.url;
    }
  }
  async sample(data) {
    if(!connected() || !this.mode || !data)return;
    this.touched=Date.now();
    if(data.status==='stopped'||data.status==='denied') {
      this.stop(data.status==='denied'?'Spotify sharing was declined.':'Broadcast ended.');return;
    }
    if(data.status==='waiting'){
      if(!this.hasRoom)this.info('Play a song in Spotify on this Mac.');
      return;
    }
    if(this.mode==='youtube' ? data.type!=='youtube' : data.type!=='track'&&data.type!=='episode') return;
    const t=track({...data,key:token(),by:person(this.who()),paused:false});
    if(!t || this.pending || !data.playing && !this.hasRoom)return;
    const state=this.read();
    if(this.hasRoom && state.owner!==tab) {this.shutdown();return;}
    const same=state.owner===tab && mediaKey(t)===mediaKey(state.current);
    const rate=clamp(data.rate||1,.25,4);
    if(same && data.playing===state.playing && rate===state.rate && Math.abs(position(state,now())-t.pos)<1.25 &&
       (!t.title||t.title===state.current.title) && state.current.by.name===t.by.name &&
       state.current.by.a===t.by.a && Math.abs(t.duration-state.current.duration)<1 && Date.now()-(this.last||0)<20000) return;
    const mode=this.mode;
    this.pending=true;
    const ok=await this.update({op:'cast',item:t,playing:data.playing===true,rate,who:tab,owner:state.owner,jam:this.jam});
    this.pending=false;
    if(!ok) {
      if(this.mode===mode) this.stop('Another playback change took priority. Try Broadcast again.');
    } else if(!this.mode) {
      this.update({op:'release',owner:tab});
    } else {
      this.hasRoom=true;this.last=Date.now();
      this.info(mode==='youtube'?'Broadcasting your YouTube tab':'Broadcasting your Spotify track');
    }
  }
  stateChanged() {
    const s=this.read();
    if(s.owner===tab && this.mode) this.hasRoom=true;
    if(s.owner!==tab && this.hasRoom) this.shutdown();
  }
  control(action,pos) {
    if(this.mode==='youtube' && this.hasRoom) this.send(action,{pos});
  }
  stop(note='') {
    const ours=this.read().owner===tab;
    this.shutdown();
    if(ours && connected())this.update({op:'release',owner:tab});
    if(note)this.toast(note);
  }
  shutdown() {
    if(!this.mode)return;
    if(this.mode==='youtube') this.send('stop');
    this.pair?.stop();this.pair=null;
    clearInterval(this.timer);
    this.mode=''; this.hasRoom=false;this.info('');this.onChange();
  }
}
