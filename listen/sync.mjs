import {token,decode,person,change} from './room.mjs';

const databaseURL='https://project-0cbb7d36-56e5-441e-8fe-default-rtdb.europe-west1.firebasedatabase.app';
export const tab=token();
let db, stateRef, self, offset=0, online=false, loaded=false, seen=false, visible=true;
let profile, mode='play', onStatus, onRoom, onPeople, heartbeat;
export const now=()=>Date.now()+offset;
export const connected=()=>online && loaded && seen && visible;
function publish() {
  if(!online || !visible) return;
  const peer={...profile,mode,at:firebase.database.ServerValue.TIMESTAMP};
  self.set(peer).catch(()=>onStatus(false,'Unable to join the room.'));
}
function register(){
  if(!online || !visible) return;
  self.onDisconnect().remove().then(publish).catch(()=>onStatus(false,'Could not register this device.'));
}
export function identify(who,role) {
  profile=person(who); mode=role; publish();
}
export async function connect(identity,hooks) {
  profile=person(identity);
  ({onStatus,onRoom,onPeople}=hooks);
  if(!globalThis.firebase?.database) throw Error('The room service could not load. Check your connection and reload.');
  firebase.initializeApp({databaseURL});
  db=firebase.database();
  const root=db.ref('listen');
  stateRef=root.child('state');
  self=root.child('peers/'+tab);
  const denied=()=>{loaded=false;onStatus(false,'Room access failed. Please reload.');};
  db.ref('.info/serverTimeOffset').on('value',snap=>{offset=Number(snap.val())||0;});
  db.ref('.info/connected').on('value',snap=>{
    online=snap.val()===true;
    onStatus(connected());
    if (online) register();
  });
  root.child('peers').on('value',snap=>{
    seen=true;
    const members=Object.entries(snap.val()||{}).filter(([,p])=>p && p.at>now()-90000).map(([id,p])=>({id,...person(p),mode:p.mode==='broadcast'?'broadcast':'play'}));
    onPeople(members); onStatus(connected());
  },denied);
  stateRef.on('value',snap=>{
    loaded=true;
    onRoom(decode(snap.val())); onStatus(connected());
  },denied);
  heartbeat=setInterval(publish,24000);
  addEventListener('pagehide',()=>{
    visible=false;
    if(online) self.remove().catch(()=>{});
  });
  addEventListener('pageshow',e=>{if(e.persisted){visible=true;register();onStatus(connected());}});
}
export async function commit(action) {
  if(!connected()) throw Error('Waiting for the room to reconnect.');
  const result=await stateRef.transaction(value=>{
    const next=change(decode(value),action,now());
    if(!next) return;
    const out=JSON.stringify(next);
    if(out.length>120000) throw Error('The queue is full.');
    return out;
  },undefined,false);
  return result.committed;
}

export const liveRef=id=>db.ref('listen/live/'+id);

// A short-lived pairing lets the Mac report one playing track. No account credentials.
export function pairMac(onSample,onLost) {
  const id=token(16), link=db.ref('listen/pair/'+id);
  let stopped=false, timer, last=Date.now();
  const receive=snap=>{
    const item=snap.val();
    if(!item || stopped || Math.abs(now()-item.at)>18000) return;
    try {
      const data=JSON.parse(item.body);
      if(!data || typeof data!=='object')return;
      last=Date.now();
      onSample(data);
    } catch {}
  };
  const lease=()=>link.child('lease').set(firebase.database.ServerValue.TIMESTAMP);
  const stop=()=>{
    if(stopped)return;
    stopped=true;
    clearInterval(timer);
    link.child('update').off('value',receive);
    link.remove().catch(()=>{});
  };
  link.onDisconnect().remove().then(lease).then(()=>{
    if(stopped){ link.remove().catch(()=>{}); return; }
    link.child('update').on('value',receive,onLost);
    timer=setInterval(()=>{
      if(!connected()||Date.now()-last>35000) {stop();onLost();return;}
      lease().catch(onLost);
    },7000);
  }).catch(onLost);
  return {url:'listen-spotify://share/'+id,stop};
}
