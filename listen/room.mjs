// Room actions are pure. Firebase can replay one against a newer state on a conflict.
export const animals = ['🦊','🐼','🐸','🐯','🐨','🦉','🐢','🐧','🐙','🦁','🐰','🦔'];
export const animalNames = ['Fox','Panda','Frog','Tiger','Koala','Owl','Turtle','Penguin','Octopus','Lion','Rabbit','Hedgehog'];
export const LIMIT = 60, HISTORY = 60;
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number(n) || 0));
const clean = (t, n) => typeof t === 'string' ? t.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, n) : '';
export function person(input) {
  const a = Math.floor(clamp(input?.a,0,animals.length-1));
  return { a, name:clean(input?.name,20) || animalNames[a] };
}
const ytID = /^[a-zA-Z0-9_-]{11}$/;
const spID = /^[a-zA-Z0-9]{22}$/;
const validKey = s => typeof s === 'string' && /^[a-f0-9]{20}$/.test(s);
export function token(n=10) {
  return Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2,'0')).join('');
}
export const mediaKey = t => t ? t.type + '/' + t.id : '';
export function urlFor(t) {
  if (t.type==='live') return '';
  if (t.type==='youtube') return 'https://www.youtube.com/watch?v='+t.id;
  if (t.type==='jam') return t.id.startsWith('session.')?'https://open.spotify.com/socialsession/'+t.id.slice(8).replace('.','?si='):'https://spotify.link/'+t.id;
  return 'https://open.spotify.com/'+t.type+'/'+t.id;
}
function timestamp(s) {
  const m = /^(\d+)h(?:(\d+)m)?(?:(\d+)s?)?$|^(\d+)m(?:(\d+)s?)?$|^(\d+(?:\.\d+)?)s?$/i.exec(s||'');
  return m ? clamp((+m[1]||0)*3600+(+m[2]||+m[4]||0)*60+(+m[3]||+m[5]||+m[6]||0),0,86400) : 0;
}
export function parseLink(input) {
  const raw=String(input).trim();
  const uri=/^spotify:(track|episode):([A-Za-z0-9]{22})$/.exec(raw);
  if(uri) return {type:uri[1],id:uri[2],pos:0};
  let url;
  try { url=new URL(/^https?:\/\//i.test(raw)?raw:'https://'+raw); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return null;
  const host=url.hostname.replace(/^www\./,'');
  const parts=url.pathname.split('/').filter(Boolean);
  let id;
  if (host==='youtu.be') id=parts[0];
  else if (['youtube.com','music.youtube.com','m.youtube.com','youtube-nocookie.com'].includes(host)) {
    if (parts[0]==='watch') id=url.searchParams.get('v');
    else if (['live','shorts','embed','v'].includes(parts[0])) id=parts[1];
  } else if (host==='open.spotify.com') {
    if (/^intl-[a-z]+$/i.test(parts[0])) parts.shift();
    if (parts[0]==='embed') parts.shift();
    if(parts[0]==='socialsession' && spID.test(parts[1])) {
      const si=url.searchParams.get('si');
      return {type:'jam',id:'session.'+parts[1]+(/^[A-Za-z0-9_-]{6,50}$/.test(si||'')?'.'+si:''),pos:0};
    }
    if (['track','episode'].includes(parts[0]) && spID.test(parts[1])) return {type:parts[0],id:parts[1],pos:timestamp(url.searchParams.get('t'))};
  } else if (host==='spotify.link' && parts.length===1 && /^[a-zA-Z0-9_-]{4,70}$/.test(parts[0])) {
    return {type:'jam',id:parts[0],pos:0};
  }
  if(!ytID.test(id)) return null;
  return {type:'youtube',id,pos:timestamp(url.searchParams.get('t')||url.searchParams.get('start')||url.hash.replace(/^#t=/,''))};
}
export function cover(track) {
  if(!track) return '';
  if(track.type==='youtube') return 'https://i.ytimg.com/vi/'+track.id+'/hqdefault.jpg';
  return /^https:\/\/i\.scdn\.co\/image\/[a-f0-9]{30,60}$/i.test(track.art) ? track.art : '';
}
export function track(t) {
  if(!t || !validKey(t.key) || typeof t.id!=='string') return null;
  if(t.type==='live'){
    if(t.id!==t.key || typeof t.pub!=='string' || !/^[A-Za-z0-9+/]{87}=$/.test(t.pub))return null;
    return {type:'live',key:t.key,id:t.id,pub:t.pub,by:person(t.by),title:'Live audio',
            pos:clamp(t.pos,0,86400),duration:0};
  }
  if(t.type==='youtube' ? !ytID.test(t.id) : t.type==='jam' ? !/^(?:[a-zA-Z0-9_-]{4,70}|session\.[a-zA-Z0-9]{22}(?:\.[a-zA-Z0-9_-]{6,50})?)$/.test(t.id) :
    !['track','episode'].includes(t.type)||!spID.test(t.id)) return null;
  const duration=clamp(t.duration,0,86400);
  const result={key:t.key,type:t.type,id:t.id,title:clean(t.title,140),author:clean(t.author,64),by:person(t.by),
    pos:clamp(t.pos,0,duration||86400),duration};
  if (t.type!=='youtube' && cover(t)) result.art=t.art;
  if(t.paused) result.paused=true;
  if(t.played) result.played=clamp(t.played,0,9e12);
  return result;
}
export function empty() {
  return {current:null,queue:[],past:[],cleared:[],playing:false,at:0,rate:1,owner:'',rev:0,jam:''};
}
export function decode(raw) {
  if (raw==null) return empty();
  try {
    const x=JSON.parse(raw);
    if (!x || typeof x!=='object' || !Number.isSafeInteger(x.rev)) return empty();
    const list = (arr,n) => Array.isArray(arr)?arr.slice(0,n).map(track).filter(t=>t && t.type!=='live'):[];
    const current=track(x.current);
    if(current?.type==='live' && !validKey(x.owner))return empty();
    return {current,queue:list(x.queue,LIMIT),past:list(x.past,HISTORY),cleared:list(x.cleared,LIMIT),
      playing:!!current && x.playing===true,at:clamp(x.at,0,9e12),rate:clamp(x.rate||1,.25,4),
      owner:current && validKey(x.owner)?x.owner:'',rev:clamp(x.rev,0,1e12),jam:jamLink(x.jam)};
  } catch { return empty(); }
}
export function position(s,now) {
  if(!s.current) return 0;
  return clamp(s.current.pos+(s.playing ? Math.max(0,now-s.at)*s.rate/1000:0),0,s.current.duration||86400);
}
export function label(t) {
  return t.title || (t.type==='youtube'?'YouTube · '+t.id:t.type==='jam'?'Spotify Jam':t.type==='track'?'Spotify track':'Spotify episode');
}
export function jamLink(s) {
  if(!s || typeof s!=='string') return '';
  const link=parseLink(s);
  return link?.type==='jam'?urlFor(link):'';
}
export function time(n) {
  const s=Math.floor(clamp(n,0,86400)), two=v=>String(v).padStart(2,'0');
  return (s>=3600?Math.floor(s/3600)+':'+two(Math.floor(s/60)%60):Math.floor(s/60))+':'+two(s%60);
}
// The active item is separate from the queue. Suspended items carry their original playhead.
export function change(state,action,now) {
  const s=structuredClone(state), a=action, c=s.current;
  if (a.expect!==undefined && a.expect!==(c?.key||'')) return null;
  if (a.owner!==undefined && a.owner!==s.owner) return null;
  const index=s.queue.findIndex(t=>t.key===a.key);
  // A live source is never recorded, so it cannot become a replayable track.
  const archive=()=>{if(c && c.type!=='live') s.past=[{...c,played:now,pos:0},...s.past].slice(0,HISTORY);};
  const suspend=()=>{
    if(!c) return;
    const pos=position(s,now);
    if(c.duration && pos>=c.duration-.25) {archive();return;}
    const saved={...c,pos};
    if(!s.playing) saved.paused=true;
    s.queue.unshift(saved);
  };
  function start(item,play=true,owner='') {
    s.current=item||null;
    s.at=now; s.rate=1; s.owner=owner; s.jam='';
    s.playing=!!item && play && !item.paused && (item.type==='youtube'||!!owner);
    if(item) { delete item.paused; delete item.played; }
  }
  const advance=()=>{archive();start(s.queue.shift());};
  switch(a.op) {
    case 'add': {
      const t=track(a.item);
      if(!t || t.type==='live') return null;
      if(!c) start(t);
      else s.queue.push(t);
      break;
    }
    case 'select': {
      if (index<0 || s.owner) return null;
      const [t]=s.queue.splice(index,1);
      archive(); start(t); break;
    }
    case 'again': {
      const t=s.past.find(t=>t.key===a.key);
      if(!t || !validKey(a.fresh)) return null;
      const item={...t,key:a.fresh,pos:0}; delete item.played;
      if(!c) start(item); else s.queue.push(item);
      break;
    }
    case 'up': case 'down': {
      const to=index+(a.op==='up'?-1:1);
      if(index<0 || !s.queue[to]) return null;
      [s.queue[index],s.queue[to]]=[s.queue[to],s.queue[index]]; break;
    }
    case 'remove': if(index<0) return null; s.queue.splice(index,1); break;
    case 'clear': if(!s.queue.length) return null; s.cleared=s.queue; s.queue=[]; break;
    case 'undo': {
      if(!s.cleared.length) return null;
      s.queue=[...s.cleared,...s.queue]; s.cleared=[]; break;
    }
    case 'next': if(!c || s.owner) return null; advance(); break;
    case 'ended': if(!c || s.owner || !s.playing) return null; advance(); break;
    case 'previous': {
      if(s.owner || !s.past.length) return null;
      const previous=s.past.shift();
      suspend(); start(previous); break;
    }
    case 'transport': {
      if(!c || s.owner || c.type!=='youtube') return null;
      c.pos=clamp(a.pos??position(s,now),0,c.duration||86400); s.at=now;
      if(a.playing!==undefined) s.playing=!!a.playing;
      if(a.rate) s.rate=clamp(a.rate,.25,4);
      break;
    }
    case 'meta': {
      if(!c || c.type!=='youtube') return null;
      const duration=clamp(a.duration,0,86400)||c.duration;
      const title=clean(a.title,140)||c.title,author=clean(a.author,64)||c.author;
      if(c.title===title && c.author===author && Math.abs(c.duration-duration)<.2) return null;
      Object.assign(c,{title,author,duration}); break;
    }
    case 'cast': {
      if(!validKey(a.who)) return null;
      const t=track(a.item);
      if(!t) return null;
      if (c && s.owner===a.who && mediaKey(t)===mediaKey(c)) {
        t.key=c.key;
        t.title ||= c.title; t.author ||= c.author; t.duration ||= c.duration;
      } else if(s.owner) archive();
      else suspend();
      const jam=t.type!=='youtube'?jamLink(a.jam):'';
      start(t,!!a.playing,a.who); s.jam=jam;
      s.rate=clamp(a.rate||1,.25,4); break;
    }
    case 'liveMute':
      if(!s.owner || s.owner!==a.owner || c?.type!=='live')return null;
      c.pos=position(s,now);s.at=now;s.playing=!a.muted;break;
    case 'release':
      if(!s.owner || s.owner!==a.owner) return null;
      advance();break;
    default:return null;
  }
  if(s.queue.length>LIMIT) return null;
  s.rev++;
  return s;
}
