import {position,clamp} from './room.mjs';
import {now,connected} from './sync.mjs';

let api;
function youtube() {
  if(window.YT?.Player)return Promise.resolve(window.YT);
  if(!api) api=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('YouTube took too long to load.')),16000);
    window.onYouTubeIframeAPIReady=()=>{clearTimeout(timer);resolve(window.YT);};
    const script=document.createElement('script');
    script.src='https://www.youtube.com/iframe_api';
    script.onerror=()=>{clearTimeout(timer);reject(Error('YouTube could not load.'));};
    document.head.append(script);
  });
  return api;
}
export async function youtubeMeta(id) {
  try {
    const r=await fetch('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent('https://www.youtube.com/watch?v='+id),{signal:AbortSignal.timeout(4500)});
    if(!r.ok)return {};
    const data=await r.json();
    return {title:data.title,author:data.author_name};
  } catch {return {};}
}
const errors={2:'Invalid YouTube link.',5:'YouTube could not play this video here.',100:'This video is private or unavailable.',101:'The uploader only allows playback on YouTube.',150:'The uploader only allows playback on YouTube.',153:'YouTube could not verify this site.'};

export class Player {
  constructor(frame,hooks) {
    Object.assign(this,{frame,...hooks});
    this.active=false;
    this.key='';
    this.ready=false;
    this.waiting=false;
    this.blocked=false;
    this.allowed=false;
    this.error=false;
    this.localPause=false;
    this.silentUntil=0;
    this.seq=0;
    setInterval(()=>this.check(),550);
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden && this.ready && this.allowed && !this.localPause) this.sync(true);
    });
  }
  mount(s,localSource) {
    const t=s.current;
    const key=t?.type==='youtube' && !localSource ? t.key:'';
    if(this.key===key) {
      if(key && this.ready && this.signature!==this.signatureOf(s)) this.sync(true);
      return;
    }
    this.key=key;
    const seq=++this.seq;
    this.localPause=false;
    this.error=false;
    this.blocked=false;
    this.waiting=false;
    this.last=null;
    this.ending=false;
    this.signature='';
    this.notice('');
    this.frame.hidden=!key;
    if(!key) {
      this.ready=false;
      this.player?.destroy?.(); this.player=null;
      this.frame.replaceChildren();return;
    }
    if(this.ready && this.player) { this.cue(s);return; }
    this.player?.destroy?.();this.player=null;
    const mount=document.createElement('div');
    this.frame.replaceChildren(mount);
    youtube().then(YT=>{
      if(seq!==this.seq)return;
      this.player=new YT.Player(mount,{
        width:'100%',height:'100%',videoId:t.id,
        playerVars:{autoplay:0,playsinline:1,controls:1,rel:0,enablejsapi:1,origin:location.origin,start:Math.floor(position(this.read(),now()))},
        events:{
          onReady:e=>{
            if(e.target!==this.player || !this.key)return;
            this.ready=true; this.sync(true);this.meta();
          },
          onStateChange:e=>{if(e.target===this.player)this.onState(e.data);},
          onAutoplayBlocked:e=>{if(e.target===this.player) this.prompt();},
          onPlaybackRateChange:e=>{
            if(this.ready && e.target===this.player && this.maySend() && Math.abs(e.data-this.read().rate)>.01) this.emit({rate:e.data});
          },
          onError:e=>{
            if(e.target!==this.player)return;
            this.error=true;
            this.notice((errors[e.data]||'YouTube playback failed.')+' Open the title above or choose Next.');
          }
        }
      });
    }).catch(e=>{if(seq===this.seq){this.error=true;this.notice(e.message+' Reload to retry.');}});
  }
  cue(s) {
    this.silentUntil=performance.now()+1500;
    const args={videoId:s.current.id,startSeconds:position(s,now())};
    this.signature=this.signatureOf(s);
    if(s.playing && this.allowed && !document.hidden) {
      this.player.loadVideoById(args);this.watchStart();
    } else {
      this.player.cueVideoById(args);
      if(s.playing)this.prompt();
    }
  }
  signatureOf(s){return [s.current?.key,s.current?.pos,s.playing,s.at,s.rate].join('/');}
  time() {return Number(this.player?.getCurrentTime?.())||0;}
  meta() {
    if(!this.ready || this.error)return;
    const s=this.read(), t=s.current;
    if(!t||t.key!==this.key)return;
    const v=this.player.getVideoData?.()||{};
    if(v.video_id && v.video_id!==t.id)return;
    const duration=this.player.getDuration?.()||0;
    if((duration>0&&Math.abs(duration-t.duration)>1) || (!t.title&&v.title) || (!t.author&&v.author)) {
      const k=[t.key,duration,v.title,v.author].join('|');
      if(this.sentMeta===k)return;
      this.sentMeta=k;
      this.update({op:'meta',expect:t.key,duration,title:v.title,author:v.author});
    }
  }
  watchStart() {
    const seq=this.seq;
    this.waiting=true;
    clearTimeout(this.timeout);
    this.timeout=setTimeout(()=>{
      if(seq===this.seq && this.waiting && this.read().playing && !this.error && this.player?.getPlayerState?.()!==1) this.prompt();
    },3900);
  }
  prompt(){
    if(!this.key || this.error || !this.read().playing)return;
    this.waiting=false; this.blocked=true;
    this.notice('Playback needs a click on this device.',true);
  }
  join() {
    this.allowed=true;this.localPause=false;this.blocked=false;
    this.notice('');
    this.sync(true);
  }
  seek(pos,playing,state=this.player.getPlayerState()) {
    // seekTo can start an unstarted YouTube embed. Cue a paused video instead
    // so joining or scrubbing a paused room never sends a play event back.
    if(!playing && (state===-1 || state===5)) {
      this.player.cueVideoById({videoId:this.read().current.id,startSeconds:pos});
    } else {
      this.player.seekTo(pos,true);
    }
  }
  sync(force=false) {
    if(!this.ready||this.error||!this.key)return;
    const s=this.read(), t=s.current;
    if(t?.key!==this.key)return;
    this.signature=this.signatureOf(s);
    if(this.localPause) return;
    this.silentUntil=performance.now()+1250;
    this.last=null;
    const want=position(s,now()), state=this.player.getPlayerState();
    if(s.playing && (!this.allowed || this.blocked)) {this.prompt();return;}
    if(!s.playing) {
      this.waiting=false;this.blocked=false;
      this.notice('');
      if(state===1||state===3)this.player.pauseVideo();
    }
    if(Math.abs(want-this.time())>(force ? .6 : 1.75)) this.seek(want,s.playing,state);
    if(this.player.getPlaybackRate?.()!==s.rate) this.player.setPlaybackRate?.(s.rate);
    if(s.playing && state!==1 && state!==3){
      if(document.hidden){this.prompt();return;}
      this.player.playVideo();this.watchStart();
    }
  }
  maySend() {
    const s=this.read();
    return this.ready && connected() && !s.owner && s.current?.key===this.key && !this.blocked && performance.now()>this.silentUntil;
  }
  emit(fields) {
    this.silentUntil=performance.now()+1100;this.last=null;
    this.update({op:'transport',expect:this.key,pos:this.time(),...fields});
  }
  request(fields) {
    this.allowed=true;this.blocked=false;
    this.silentUntil=performance.now()+1350;this.last=null;
    if(this.ready && !this.error){
      if(fields.pos!=null)this.seek(fields.pos,fields.playing??this.read().playing);
      if(fields.playing===true){this.player.playVideo();this.watchStart();}
      else if(fields.playing===false)this.player.pauseVideo();
    }
    return this.update({op:'transport',expect:this.key,...fields});
  }
  onState(code) {
    if(!this.key||!this.ready||this.error)return;
    const s=this.read();
    if(this.key!==s.current?.key)return;
    const data=this.player.getVideoData?.();
    if(data?.video_id && data.video_id!==s.current.id)return;
    this.meta();
    if(code===1) {
      const joining=this.blocked||!this.allowed||this.localPause;
      this.allowed=true;this.waiting=false;this.blocked=false;this.localPause=false;
      this.notice('');
      if(s.playing && joining) this.sync(true);
      else if(!s.playing && !s.owner && (this.maySend()||joining)) this.emit({playing:true});
      else if(!s.playing && s.owner) this.sync();
    } else if(code===2 && s.playing && !this.waiting && performance.now()>this.silentUntil) {
      if(s.owner){this.localPause=true;this.notice('Paused on this device.',true);}
      else if(this.maySend()) this.emit({playing:false});
    } else if(code===0 && s.playing && !s.owner && !this.ending && !this.blocked) {
      this.ending=true;
      this.update({op:'ended',expect:this.key}).finally(()=>{this.ending=false;});
    }
  }
  check() {
    if(!this.ready || !this.key || this.error || !connected())return;
    const s=this.read();
    if(s.current?.key!==this.key)return;
    this.meta();
    const code=this.player.getPlayerState();
    if(this.localPause||this.blocked||this.waiting || performance.now()<this.silentUntil)return;
    const t=this.time(), at=now();
    const delta=t-position(s,at);
    if(this.last && this.maySend() && (code===1 || code===2) && Math.abs(delta)>1.35) {
      const moved=t-this.last.t-(this.last.code===1?(at-this.last.at)*s.rate/1000:0);
      if(Math.abs(moved)>1.3 && !document.hidden && this.last.code!==3) {
        this.emit({pos:clamp(t,0,s.current.duration||86400)});return;
      }
    }
    if(code===1 && (!s.playing || Math.abs(delta)>1.85))this.sync();
    this.last={code,t,at};
  }
}
