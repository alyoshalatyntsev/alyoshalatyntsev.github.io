import {animals,animalNames,parseLink,jamLink,person,time,token,label,urlFor,cover,mediaKey,position,empty,clamp,LIMIT} from './room.mjs';
import {tab,connect,connected,commit,now,identify} from './sync.mjs';
import {Player,youtubeMeta} from './player.mjs';
import {Broadcast} from './sources.mjs';

const $=id=>document.getElementById(id);
const el=(tag,cls='',text='')=>{const e=document.createElement(tag); e.className=cls;e.textContent=text;return e;};
const icon=(which,cls='')=>{
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');
  use.setAttribute('href','#i-'+which);svg.append(use);svg.setAttribute('class',cls);svg.setAttribute('aria-hidden','true');return svg;
};
function button(text,cb,cls='actionRow',symbol='') {
  const e=el('button',cls,text);
  e.type='button';e.onclick=cb;if(symbol)e.prepend(icon(symbol));return e;
}
const storage={get(k){try{return localStorage.getItem(k);}catch{return null;}},set(k,v){try{localStorage.setItem(k,v);}catch{}}};
const animal=storage.get('listenAnimal')??storage.get('goAnimal');
let me=person({a:animal??Math.floor(Math.random()*animals.length),name:storage.get('listenName')??storage.get('goName')});
let state=empty(),peers=[],historySize=8,dragging=false,online=false,orphanTimer,toastTimer,shown='',hasData=false,hadConnection=false;
let role='play',adding=false;
const read=()=>state;
function toast(msg) {
  $('toast').textContent=msg; $('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3400);
}
async function update(a) {
  try {
    const changed=await commit(a);
    if(!changed && !['meta','release','ended','cast'].includes(a.op))toast('The queue changed. Try again.');
    return changed;
  } catch(e) {toast(connected()?'Could not save that change. Try again.':'Reconnecting…');return false;}
}
function notice(msg='',join=false) {
  $('playNotice').hidden=!msg;
  $('playNotice').querySelector('span').textContent=msg;
  $('join').hidden=!join;
  controls();
}
const player=new Player($('frame'),{read,update,notice});
const source=new Broadcast({
  read,update,who:()=>me,toast,
  ready(){if(shown==='youtube'&&$('dialog').open) showYouTube();},
  info(msg){$('broadcastNotice').hidden=!msg;$('broadcastNotice').querySelector('span').textContent=msg;},
  onChange(){
    role=source.mode?'broadcast':'play';
    identify(me,role);
    people();controls();
  }
});
function avatar(who,you=false,showName=false) {
  const p=person(who), chip=el('span','person'+(you?' you':''),animals[p.a]);
  chip.title=p.name+(you?' (you)':'');
  chip.setAttribute('aria-label',chip.title);
  if(showName)chip.append(el('small','',you?'You':p.name));
  return chip;
}
function people(){
  $('profile').textContent=animals[me.a];
  $('profile').title=me.name+' · Edit your name and avatar';
  $('players').replaceChildren();$('broadcasters').replaceChildren();
  const all=peers.filter(p=>p.id!==tab);
  all.unshift({...me,id:tab,mode:role});
  for(const m of ['play','broadcast']){
    const group=all.filter(p=>p.mode===m);
    const area=$(m==='play'?'players':'broadcasters');
    for(const p of group.slice(0,5))area.append(avatar(p,p.id===tab,group.length<2));
    if(group.length>5)area.append(el('small','','+'+(group.length-5)));
  }
  $('playRole').setAttribute('aria-pressed',String(role==='play'));
  $('broadcastRole').setAttribute('aria-pressed',String(role==='broadcast'));
  $('connection').textContent=online?all.length+' here':hadConnection?'Reconnecting…':'Connecting…';
  $('connection').classList.toggle('live',online);
}
function status(ok,msg=''){
  const changed=ok!==online;
  online=ok;
  if(ok) hadConnection=true;
  if(changed||msg) {
    if(!ok && source.mode) source.shutdown();
    $('offline').hidden=ok || !hadConnection&&!msg;
    $('offline').textContent=msg||'Reconnecting to the room…';
    people();controls();
    if(ok)player.sync(true);
    checkOwner();
  }
}
function checkOwner(){
  const id=state.owner;
  clearTimeout(orphanTimer);
  if(!online || !id || peers.some(p=>p.id===id && p.mode==='broadcast'))return;
  if(id===tab && source.mode)return;
  orphanTimer=setTimeout(()=>{
    if(connected() && state.owner===id && !peers.some(p=>p.id===id && p.mode==='broadcast')) update({op:'release',owner:id});
  },4000);
}
function controls(){
  const t=state.current, yt=t?.type==='youtube', live=!!state.owner, mine=live&&state.owner===tab;
  const controllable=!!yt && (!live || mine);
  const joining=yt && (player.blocked||player.localPause);
  $('previous').disabled=!online||live||!state.past.length||state.queue.length>=LIMIT;
  $('next').disabled=!online||live||!t;
  $('next').title=!state.queue.length && t?'Finish this track':'Next track';
  $('back').disabled=$('forward').disabled=!online||!controllable||!t?.duration;
  $('timeline').disabled=!online||!controllable||!t?.duration;
  $('toggle').disabled=!online||!yt||(live&&!mine&&!state.playing);
  const run=state.playing&&!joining;
  const verb=joining?'Join playback':run?'Pause':'Play';
  $('toggle').setAttribute('aria-label',verb);$('toggle').title=verb;
  $('toggle').querySelector('use').setAttribute('href',run?'#i-pause':'#i-play');
  $('clear').disabled=!online||!state.queue.length;
  $('undo').disabled=!online||!state.cleared.length;
  $('add').disabled=!online||adding;
  $('broadcastRole').disabled=!online;
  $('count').textContent=state.queue.length;
}
function drawTime(pos=position(state,now())){
  const total=state.current?.duration||0;
  $('elapsed').textContent=time(pos);
  $('left').textContent=total?'−'+time(Math.max(0,total-pos)):state.current?'−:−−':'−0:00';
  const slider=$('timeline');
  slider.max=String(total||1);
  if(!dragging)slider.value=String(total?pos:0);
  slider.style.setProperty('--filled',(total?100*clamp(pos/total,0,1):0)+'%');
  slider.setAttribute('aria-valuetext',time(pos)+(total?' of '+time(total):''));
}
function render(s) {
  const old=state;
  state=s;
  source.stateChanged();
  const t=s.current,mine=!!s.owner&&s.owner===tab;
  if(t?.key!==old.current?.key)dragging=false;
  const image=!!t && (t.type!=='youtube'||mine);
  const picture=image && cover(t);
  $('art').hidden=!!t && !image;
  $('screen').className=!t?'empty':image?'music':'';
  const src=picture||'cover.svg';
  if($('cover').getAttribute('src')!==src)$('cover').src=src;
  $('cover').classList.toggle('photo',!!picture && t.type!=='youtube');
  $('cover').alt=picture?label(t):'';
  const spotify=t && t.type!=='youtube';
  $('service').hidden=!spotify;
  document.querySelector('.details').hidden=!t;
  document.title=t?label(t)+' · Listen':'Listen';
  if(t){
    $('title').textContent=label(t);$('title').href=urlFor(t);
    const info=[t.author,spotify?'Spotify':'YouTube'];
    if(spotify&&!s.owner&&t.type!=='jam') info.push('Opens in Spotify');
    $('subtitle').textContent=info.filter(Boolean).join(' · ');
    $('credit').className=s.owner?'live':'';
    $('credit').replaceChildren(avatar(t.by,false,true));
    if(s.owner)$('credit').prepend(icon('radio'));
    $('credit').title=(s.owner?'Broadcast by ':'Added by ')+t.by.name;
    if(spotify){
      $('openService').href=s.jam||urlFor(t);
      $('openService').replaceChildren(s.jam||t.type==='jam'?'Join Spotify Jam':'Open in Spotify',icon('external'));
    }
  }
  player.mount(s,mine);
  if(!hasData || old.owner!==s.owner || JSON.stringify([old.queue,old.past])!==JSON.stringify([s.queue,s.past])) renderLists();
  hasData=true;
  controls();drawTime();checkOwner();
}
$('cover').onerror=()=>{if($('cover').getAttribute('src')!=='cover.svg'){$('cover').src='cover.svg';$('cover').classList.remove('photo');}};
function row(t,past) {
  const r=el('article','item card');
  const click=()=>{
    if(past){queueAgain(t);return;}
    if(state.owner){trackMenu(t,false);return;}
    player.allowed=true;
    update({op:'select',key:t.key,expect:state.current?.key||''});
  };
  const body=button('',click,'rowTrack');
  const img=el('img','thumb');
  img.alt='';img.loading='lazy';img.src=cover(t)||'cover.svg';
  img.onerror=()=>{img.onerror=null;img.src='cover.svg';};
  const info=el('span','trackInfo');
  info.append(el('span','name',label(t)));
  const detail=el('span','subline');
  if(!past && t.pos>0)detail.append(el('span','resume','Resume at '+time(t.pos)+' · '));
  detail.append([t.author|| (t.type==='youtube'?'YouTube':'Spotify'),t.duration?time(t.duration):'',past&&t.played?new Date(t.played).toLocaleDateString(undefined,{day:'numeric',month:'short'}):''].filter(Boolean).join(' · '));
  info.append(detail);
  body.append(img,info);
  body.title=(past?'Add to queue':state.owner?'Track options':'Play now')+' · '+label(t);
  const menu=button('',()=>trackMenu(t,past),'flat','more');
  menu.setAttribute('aria-label','Options for '+label(t));
  r.append(body,avatar(t.by),menu);return r;
}
function renderLists(){
  $('queue').replaceChildren(...state.queue.map(t=>row(t,false)));
  $('past').replaceChildren(...state.past.slice(0,historySize).map(t=>row(t,true)));
  $('more').hidden=historySize>=state.past.length;
}
function modal(title,key=''){
  shown=key;
  const body=$('dialogBody');body.replaceChildren(el('h2','',title));
  if(!$('dialog').open)$('dialog').showModal();
  return body;
}
function close(){$('dialog').close();shown='';}
function action(text,detail,fn,what=''){
  const b=button('',fn,'actionRow',what);
  const span=el('span','',text);
  if(detail)span.append(el('small','',detail));b.append(span);return b;
}
function external(text,href,cls='actionRow'){
  const a=el('a',cls,text);a.href=href;a.target='_blank';a.rel='noopener noreferrer';
  a.append(icon('external'));return a;
}
async function queueAgain(t) {
  if(state.queue.length>=LIMIT){toast('Queue full. Remove a track first.');return;}
  player.allowed=true;
  if(await update({op:'again',key:t.key,fresh:token()}))toast('Added to the player.');
}
function trackMenu(t,past){
  const b=modal(label(t));
  const act=(op)=>{close();player.allowed=true;update({op,key:t.key,expect:op==='select'?state.current?.key||'':undefined});};
  if(past)b.append(button('Add to queue',()=>{close();queueAgain(t);},'actionRow','plus'));
  else {
    const i=state.queue.findIndex(x=>x.key===t.key);
    if(!state.owner)b.append(button(t.pos?'Resume now':'Play now',()=>act('select'),'actionRow','play'));
    if(i>0)b.append(button('Move up',()=>act('up')));
    if(i<state.queue.length-1)b.append(button('Move down',()=>act('down')));
    b.append(button('Remove from queue',()=>act('remove'),'actionRow danger'));
  }
  b.append(external(t.type==='youtube'?'Open on YouTube':'Open in Spotify',urlFor(t)));
}
function editProfile(){
  const b=modal('Your profile'),grid=el('div','animals');
  const field=el('input');field.type='text';field.maxLength=20;
  let picked=me.a;
  field.value=me.name===animalNames[picked]?'':me.name; field.placeholder=animalNames[picked];
  const choose=i=>{picked=i; field.placeholder=animalNames[i];Array.from(grid.children).forEach((node,k)=>node.setAttribute('aria-pressed',String(k===i)));};
  animals.forEach((animal,i)=>{const btn=button(animal,()=>choose(i),'');btn.setAttribute('aria-label',animalNames[i]);grid.append(btn);});
  choose(picked);
  const label=el('label','','Display name');label.append(field);
  const save=()=>{
    me=person({a:picked,name:field.value});
    storage.set('listenName',me.name);storage.set('listenAnimal',String(me.a));
    identify(me,role);people();close();
  };
  field.onkeydown=e=>{if(e.key==='Enter')save();};
  b.append(grid,label,button('Save',save,'primary'));
}
function showYouTube(){
  const b=modal('YouTube tab','youtube');
  if(source.extension){
    b.append(el('p','','This public room will follow the YouTube video playing in Chrome, including video changes, pauses and seeks. Videos stay in the shared history. Stop or close Listen to end sharing.'));
    b.append(button('Start broadcast',()=>{close();source.start('youtube');},'primary','radio'));
    return;
  }
  b.append(el('p','','To follow another YouTube tab, install the Chrome extension once on the broadcasting computer.'));
  const list=el('ol');
  for(const line of ['Unzip Listen YouTube.','Open chrome://extensions, enable Developer mode and choose Load unpacked.','Choose the unzipped folder and reload this page.'])list.append(el('li','',line));
  const a=el('a','primary','Download extension');a.href='listen-youtube.zip';a.download='';
  b.append(list,a,button('Back',broadcastDialog,'actionRow'));
  source.send('hello');
}
function showSpotify(){
  const b=modal('Spotify on Mac');
  b.append(el('p','','Share your track, cover and playback position. To listen together, paste a Spotify Jam invitation below. Anyone in this public room can see the link. Remote listeners need Premium.'));
  const field=el('input');field.type='text';field.placeholder='https://spotify.link/…';field.maxLength=512;
  const lab=el('label','','Jam invitation (optional)');lab.append(field);b.append(lab);
  const message=el('p');message.hidden=true;b.append(message);
  b.append(button('Open Listen Broadcast',()=>{
    const jam=jamLink(field.value);
    if(field.value.trim()&&!jam){message.hidden=false;message.textContent='Use a Spotify Jam invitation link.';return;}
    close();source.start('spotify',jam);
  },'primary','radio'));
  const p=el('p','','First time on a Mac? ');
  const a=el('a','','Download the helper');a.href='listen-mac.zip';a.download='';p.append(a,', unzip it and run Install.command. Requires Apple’s command line tools.');b.append(p);
  b.append(external('How to start a Jam','https://support.spotify.com/us/article/jam/'));
}
function broadcastDialog(){
  if(source.mode){
    modal('Broadcast').append(button('Stop broadcasting',()=>{close();source.stop();},'primary'));return;
  }
  if(!online)return;
  if(state.queue.length>=LIMIT && !state.owner){toast('Make room in the queue for the current track first.');return;}
  const b=modal('Broadcast');
  b.append(el('p','',state.owner?'Taking over will end the current broadcast.':state.current?'The current track will be first in the queue, saved at its present position.':'Choose what to share with everyone here.'));
  b.append(action('YouTube tab','Follow the video playing in Chrome',showYouTube,'play'),
    action('Spotify on Mac','Share your track or Jam invitation',showSpotify,'radio'));
}
$('dialog').onclick=e=>{if(e.target===$('dialog') && !document.elementFromPoint(e.clientX,e.clientY)?.closest('#dialogBody'))close();};
$('close').onclick=close;
$('profile').onclick=editProfile;
$('playRole').onclick=()=>{
  if(source.mode)source.stop();
  else if(state.current?.type==='youtube' && state.playing)player.join();
  else if(!state.current)$('link').focus();
  else if(state.current.type==='youtube'&&!state.owner)$('toggle').click();
  else if(state.current.type!=='youtube')$('openService').click();
};
$('broadcastRole').onclick=broadcastDialog;
$('stopBroadcast').onclick=()=>source.stop();
$('share').onclick=async()=>{
  const url=location.origin+location.pathname;
  try {await navigator.clipboard.writeText(url);toast('Room link copied.');}
  catch{const b=modal('Room link'),f=el('input');f.value=url;f.type='text';f.readOnly=true;b.append(f);f.select();}
};
$('join').onclick=()=>player.join();
$('toggle').onclick=()=>{
  if(!state.current)return;
  if(state.owner===tab){source.control(state.playing?'pause':'play');return;}
  if(player.blocked||player.localPause){player.join();return;}
  if(state.owner){player.localPause=true;player.player?.pauseVideo?.();notice('Paused on this device.',true);return;}
  const pos=position(state,now());
  player.request({playing:!state.playing,pos:!state.playing && state.current.duration && pos>=state.current.duration?0:pos});
};
function seek(pos){
  if(!state.current?.duration)return;
  pos=clamp(pos,0,state.current.duration);
  if(state.owner===tab)source.control('seek',pos);
  else if(!state.owner)player.request({pos});
}
$('back').onclick=()=>seek(position(state,now())-15);
$('forward').onclick=()=>seek(position(state,now())+15);
$('timeline').oninput=e=>{dragging=true;drawTime(+e.target.value);};
$('timeline').onchange=e=>{dragging=false;seek(+e.target.value);};
$('timeline').onpointercancel=()=>{dragging=false;drawTime();};
for(const op of ['next','previous']) $(op).onclick=()=>{player.allowed=true;update({op,expect:state.current?.key||''});};
$('clear').onclick=async()=>{if(await update({op:'clear'}))toast('Queue cleared. Use Undo to restore it.');};
$('undo').onclick=async()=>{
  if(state.queue.length+state.cleared.length>LIMIT) {toast('Remove a track to make room first.');return;}
  if(await update({op:'undo'}))toast('Queue restored.');
};
$('more').onclick=()=>{historySize+=12;renderLists();};
$('link').oninput=()=>{
  $('addError').hidden=true;
  const link=parseLink($('link').value);
  const title=$('spotifyTitle');
  title.hidden=!link || link.type==='youtube' || link.type==='jam';
  if(title.hidden)title.value='';
};
function setAdding(busy) {
  adding=busy;
  $('add').setAttribute('aria-busy',String(busy));
  $('add').querySelector('span').textContent=busy?'Adding…':'Add';
  controls();
}
$('addForm').onsubmit=async e=>{
  e.preventDefault();
  if(adding)return;
  const field=$('link'),link=field.value;
  const data=parseLink(link);
  const fail=msg=>{$('addError').textContent=msg;$('addError').hidden=false;field.focus();};
  if(!data)return fail('Paste a YouTube video, Spotify track, episode or Jam link.');
  if(state.queue.length>=LIMIT)return fail('The queue is full. Remove a track first.');
  setAdding(true);
  player.allowed=true;
  const meta=data.type==='youtube'?await youtubeMeta(data.id):{title:$('spotifyTitle').value};
  const item={...data,...meta,key:token(),by:me};
  const ok=await update({op:'add',item});
  setAdding(false);
  if(ok){
    if(field.value===link){
      field.value='';field.oninput();field.blur();$('spotifyTitle').blur();
    }
    if(state.current?.key===item.key)$('player').scrollIntoView({block:'nearest'});
    else toast('Added to the queue.');
  }
};
document.onkeydown=e=>{
  if($('dialog').open||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||/INPUT|TEXTAREA|BUTTON|A/.test(e.target.tagName))return;
  const id={' ':'toggle',ArrowLeft:'back',ArrowRight:'forward'}[e.key];
  if(id){e.preventDefault();$(id).click();}
};
setInterval(()=>{if(!dragging)drawTime();},250);
people();controls();
connect(me,{onRoom:render,onPeople:list=>{peers=list;people();checkOwner();},onStatus:status}).catch(e=>status(false,e.message));
setTimeout(()=>{if(!online&&!hadConnection)status(false,'Still connecting. Check your connection or reload.');},11000);
