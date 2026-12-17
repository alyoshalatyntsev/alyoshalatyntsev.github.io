import {connected,tab,pairMac,now} from './sync.mjs';
import {token,person,track,mediaKey,position} from './room.mjs';
import {identity,transmit,subscribe} from './channel.mjs';

export function canShare(){
  return !!(navigator.mediaDevices?.getDisplayMedia && window.RTCPeerConnection && crypto.subtle);
}

// Display capture requires video even when the only output is sound.
// Never preview, send or store that track, the surface title or the device ID.
export async function captureAudio(){
  const stream=await navigator.mediaDevices.getDisplayMedia({
    video:{displaySurface:'browser',width:{ideal:160},height:{ideal:90},frameRate:{ideal:5,max:8}},
    audio:{suppressLocalAudioPlayback:false,echoCancellation:false,noiseSuppression:false,autoGainControl:false},
    selfBrowserSurface:'exclude',surfaceSwitching:'exclude',systemAudio:'include',windowAudio:'window'
  });
  const surface=stream.getVideoTracks()[0]?.getSettings?.().displaySurface;
  const track=stream.getAudioTracks().find(t=>t.readyState==='live');
  for(const item of stream.getTracks())if(item!==track)item.stop();
  if(!track)throw Error('No sound was shared. Choose a playing tab and turn on “Share tab audio” in the browser picker.');
  return {track,surface};
}

export class Broadcast {
  constructor(hooks){
    Object.assign(this,hooks);
    this.mode='';
    this.count=0;
    this.status='';
    this.picking=false;
    this.audio.volume=1;
    window.addEventListener('pagehide',()=>this.stop());
  }

  async start(){
    if(!connected() || this.picking || this.mode)return;
    this.picking=true;
    const previous=this.read();
    let chosen;
    try{
      // Calling from the button handler keeps the browser's user activation.
      chosen=await captureAudio();
    }catch(e){
      this.picking=false;
      if(e.name==='NotAllowedError')this.toast('Sharing cancelled or denied. Nothing was broadcast.');
      else if(e.name==='Error')this.problem(e.message);
      else this.problem('The browser could not share audio. Try a playing tab in desktop Chrome or Edge and allow audio sharing.');
      return;
    }
    this.picking=false;
    const {track,surface}=chosen;
    if(!connected()||track.readyState!=='live'){track.stop();return;}
    const key=token();
    const host=this.host={key,track,surface};
    track.onended=()=>{if(this.host===host)this.stop('Audio sharing ended.');};
    this.mode='live';
    this.info('Starting audio sharing…');
    this.onChange();
    try{
      host.keys=await identity();
      if(this.host!==host)return;
      const item={type:'live',id:key,key,pub:host.keys.pub,by:person(this.who())};
      const ok=await this.update({op:'cast',who:tab,owner:previous.owner,expect:previous.current?.key||'',item,playing:true});
      if(!ok){
        if(this.host===host)this.stop('The player changed. Choose Broadcast again.');
      }else if(this.host!==host){
        this.update({op:'release',owner:tab,expect:key});
      }
    }catch{
      if(this.host===host)this.stop('Unable to start sharing. Please try again.');
    }
  }

  // Preserve the separate #spotify entry for existing Mac metadata users.
  // The normal Broadcast action only uses browser media capture.
  startDetails(jam){
    if(!connected()||this.mode||this.picking)return;
    const active=this.details={};
    this.mode='spotify';
    this.info('Approve track sharing on your Mac, then play a song in Spotify.');
    this.onChange();
    active.pair=pairMac(async data=>{
      if(this.details!==active)return;
      if(data.status==='denied'||data.status==='stopped'){this.stop('Spotify sharing ended.');return;}
      if(active.pending || (!active.started&&!data.playing) || !['track','episode'].includes(data.type))return;
      const s=this.read();
      const item=track({...data,key:token(),by:person(this.who()),paused:false});
      if(!item)return;
      if(s.owner===tab && mediaKey(item)===mediaKey(s.current) && s.playing===data.playing &&
         Math.abs(item.pos-position(s,now()))<1.25 && item.title===s.current.title)return;
      active.pending=true;
      const ok=await this.update({op:'cast',item,who:tab,owner:s.owner,playing:data.playing===true,jam});
      active.pending=false;
      if(active!==this.details){
        if(ok && !this.mode)this.update({op:'release',owner:tab});
      }else if(ok)this.info('Sharing Spotify track details');
      else this.stop('The player changed. Spotify sharing ended.');
    },()=>{if(this.details===active)this.stop('Spotify helper disconnected.');});
    location.href=active.pair.url;
  }

  stateChanged(){
    const s=this.read(),item=s.current,host=this.host;
    const live=item?.type==='live';
    if(this.details){
      if(s.owner===tab && !live)this.details.started=true;
      else if(this.details.started)this.shutdown();
    }
    if(this.listener && (!live || this.listener.key!==item.key || this.listener.pub!==item.pub || s.owner===tab))this.leave();
    if(host && live && item.key===host.key && s.owner===tab && item.pub===host.keys?.pub){
      if(!host.end){
        this.count=0;
        this.watch(host.track);
        this.info('Sharing '+({browser:'tab',monitor:'system',window:'window'}[host.surface]||'live')+' audio');
        host.end=transmit(host.key,host.keys,host.track,{
          count:n=>{if(this.host===host){this.count=n;this.refresh();}},
          failed:()=>{if(this.host===host)this.stop('Connection lost. Audio sharing stopped.');}
        });
      }
    }else if(host?.end){
      this.shutdown();
      this.toast('Your broadcast has ended.');
    }
    if(!live)this.status='';
  }

  async toggle(){
    const s=this.read();
    if(s.current?.type!=='live')return;
    if(s.owner===tab){
      const host=this.host;
      if(!host?.end || host.busy)return;
      host.busy=true;
      const muted=host.track.enabled;
      // Mute immediately. Only the host's own click may re-enable capture.
      if(muted)host.track.enabled=false;
      this.refresh();
      const ok=await this.update({op:'liveMute',owner:tab,expect:host.key,muted});
      host.busy=false;
      if(host!==this.host)return;
      if(!ok){this.stop('Could not change audio sharing. Broadcast stopped.');return;}
      host.track.enabled=!muted;
      this.refresh();
    }else if(this.listener && !this.listener.paused){
      if(!this.listener.connected){this.leave();this.refresh();return;}
      this.listener.paused=true;
      this.audio.pause();
      this.status='Paused on this device';
      this.refresh();
    }else this.listen();
  }

  listen(){
    const s=this.read();
    if(!connected() || s.current?.type!=='live' || s.owner===tab || this.mode)return;
    if(!window.RTCPeerConnection || !crypto.subtle){
      this.problem('Use a current browser that supports live audio.');return;
    }
    const sub=this.listener;
    if(sub){
      sub.paused=false;
      if(this.audio.srcObject)this.play(sub);
      else {this.status='Connecting…';this.refresh();}
      return;
    }
    this.connectTo(s.current,0);
  }
  connectTo(item,attempt){
    const sub=this.listener={key:item.key,pub:item.pub,paused:false,connected:false};
    this.status=attempt?'Reconnecting audio…':'Connecting…';
    this.refresh();
    sub.end=subscribe(item,{
      audio:track=>{
        if(sub!==this.listener){track.stop();return;}
        this.audio.srcObject=new MediaStream([track]);
        this.watch(track);
        if(!sub.paused)this.play(sub);
      },
      connected:()=>{
        if(sub!==this.listener)return;
        sub.connected=true;
        if(!sub.paused)this.status='Listening live';
        this.refresh();
      },
      failed:()=>{
        if(sub!==this.listener)return;
        this.leave();
        if(!attempt && !sub.paused && connected() && this.read().current?.key===item.key){
          this.connectTo(item,1);
        }else{
          this.status='Audio could not connect. Press play to retry.';
          this.refresh();
        }
      }
    });
  }
  async play(sub){
    try{
      await this.audio.play();
      if(sub!==this.listener || sub.paused)return;
      this.status=sub.connected?'Listening live':'Connecting…';
    }catch{
      if(sub!==this.listener || sub.paused)return;
      this.status='Press play to enable sound';
      sub.paused=true;
    }
    this.refresh();
  }
  leave(){
    const sub=this.listener;
    this.listener=null;
    sub?.end?.();
    this.audio.pause();
    this.audio.srcObject?.getTracks().forEach(t=>t.stop());
    this.audio.srcObject=null;
    this.status='';
    this.watch(null);
  }
  stop(note=''){
    const key=this.host?.key || (this.details && this.read().current?.key);
    this.shutdown();
    if(key && this.read().owner===tab && connected())this.update({op:'release',owner:tab,expect:key});
    if(note)this.toast(note);
  }
  shutdown(){
    const host=this.host;
    this.host=null;
    if(host){
      host.track.onended=null;
      host.track.stop();
      host.end?.();
    }
    if(this.details){
      this.details.pair?.stop();
      this.details=null;
    }
    if(this.mode){
      this.mode='';
      this.silent=false;
      this.count=0;
      this.info('');
      this.onChange();
    }
    this.leave();
  }
}
