// Firebase exchanges short-lived connection messages. Audio travels directly
// from the chosen track to each listener over an encrypted WebRTC connection.
import {token} from './room.mjs';
import {tab,liveRef} from './sync.mjs';

const curve={name:'ECDH',namedCurve:'P-256'};
const encode=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decode=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const utf8=new TextEncoder();
export async function identity(){
  const {publicKey,privateKey}=await crypto.subtle.generateKey(curve,false,['deriveKey']);
  return {privateKey,pub:encode(await crypto.subtle.exportKey('raw',publicKey))};
}
async function sessionKey(local,remote){
  const other=await crypto.subtle.importKey('raw',decode(remote),curve,false,[]);
  return crypto.subtle.deriveKey({name:'ECDH',public:other},local.privateKey,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
// Encrypt SDP and connectivity candidates, including network addresses, before
// sending them to the database. Bind each message to its direction and request.
async function seal(key,route,value){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(route)},
    key,utf8.encode(JSON.stringify(value)));
  return encode(iv)+encode(body);
}
async function unseal(key,route,value){
  const iv=decode(value.slice(0,16));
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:utf8.encode(route)},key,decode(value.slice(16)));
  return JSON.parse(new TextDecoder().decode(raw));
}

// Music is commonly stereo. Negotiate it when the browser offers Opus.
export function stereo(sdp){
  const opus=/^a=rtpmap:(\d+) opus\/48000\/2/im.exec(sdp);
  if(!opus)return sdp;
  return sdp.replace(new RegExp('^a=fmtp:'+opus[1]+' ([^\\r\\n]+)','m'),line=>{
    for(const field of ['stereo=1','sprop-stereo=1','maxaveragebitrate=128000']){
      if(!line.includes(field.split('=')[0]+'='))line+=';'+field;
    }
    return line;
  });
}

function peer(base,id,local,remote,track,events){
  const sender=!!track;
  const outgoing=sender?'host':'guest',incoming=sender?'guest':'host';
  const wire=base.child('wire/'+id),inbox=wire.child(incoming),outbox=wire.child(outgoing);
  const pc=new RTCPeerConnection({iceServers:[
    {urls:['stun:stun.l.google.com:19302','stun:stun.cloudflare.com:3478']}
  ]});
  const key=sessionKey(local,remote);
  let closed=false,connected=false,read=Promise.resolve(),write=Promise.resolve();
  const candidates=[];
  let timeout=setTimeout(fail,18000);
  function close(){
    if(closed)return;
    closed=true;
    clearTimeout(timeout);
    inbox.off('child_added',receive);
    pc.close();
    // Flush pending signaling before removing both directions.
    write.finally(()=>wire.remove().catch(()=>{}));
  }
  function fail(){
    if(closed)return;
    close();events.failed();
  }
  function send(data){
    write=write.then(async()=>{
      if(closed)return;
      const ciphertext=await seal(await key,id+outgoing,data);
      if(!closed)await outbox.push(ciphertext);
    }).catch(fail);
  }
  function receive(snap){
    read=read.then(async()=>{
      if(closed)return;
      let msg;
      try{msg=await unseal(await key,id+incoming,snap.val());}
      catch{return;}
      if(closed)return;
      if(msg.ice){
        if(!pc.remoteDescription)candidates.push(msg.ice);
        else await pc.addIceCandidate(msg.ice);
        return;
      }
      if(pc.remoteDescription || msg.type!==(sender?'answer':'offer'))return;
      if(!/^m=audio /m.test(msg.sdp) || (msg.sdp.match(/^m=/gm)||[]).length!==1)throw Error('Expected one audio track.');
      await pc.setRemoteDescription({type:msg.type,sdp:stereo(msg.sdp)});
      for(const ice of candidates)await pc.addIceCandidate(ice);
      if(!sender){
        pc.getTransceivers()[0].direction='recvonly';
        await pc.setLocalDescription(await pc.createAnswer());
        send(pc.localDescription.toJSON());
      }
    }).catch(fail);
  }
  pc.onicecandidate=e=>{
    if(e.candidate && e.candidate.candidate)send({ice:e.candidate.toJSON()});
  };
  pc.onconnectionstatechange=()=>{
    if(closed)return;
    if(pc.connectionState==='connected'){
      clearTimeout(timeout);
      if(!connected){connected=true;events.connected?.();}
    }else if(pc.connectionState==='disconnected'){
      clearTimeout(timeout);timeout=setTimeout(fail,8500);
    }else if(pc.connectionState==='failed')fail();
  };
  pc.ontrack=event=>{
    if(closed || sender || event.track.kind!=='audio')return;
    events.audio(event.track);
  };
  inbox.on('child_added',receive,fail);
  key.then(async()=>{
    if(closed || !sender)return;
    if(track.kind!=='audio'||track.readyState!=='live')throw Error('Source ended.');
    pc.addTransceiver(track,{direction:'sendonly',streams:[new MediaStream([track])]});
    await pc.setLocalDescription(await pc.createOffer());
    send(pc.localDescription.toJSON());
  }).catch(fail);
  return {close};
}

export function transmit(session,local,track,events){
  const base=liveRef(session),requests=base.child('requests');
  const links=new Map();
  let closed=false;
  function count(){
    events.count([...links.values()].filter(x=>x.ready).length);
  }
  function drop(who){
    const prior=links.get(who);
    if(prior){prior.channel.close();links.delete(who);count();}
  }
  function join(snap){
    const who=snap.key,request=snap.val();
    if(closed || who===tab || links.get(who)?.id===request.id)return;
    drop(who);
    const node={id:request.id,ready:false};
    node.channel=peer(base,request.id,local,request.pub,track,{
      connected(){node.ready=true;count();},
      failed(){if(links.get(who)===node)drop(who);}
    });
    links.set(who,node);
  }
  const leave=snap=>drop(snap.key);
  base.onDisconnect().remove().then(()=>{
    if(closed)return;
    requests.on('child_added',join,events.failed);
    requests.on('child_changed',join,events.failed);
    requests.on('child_removed',leave,events.failed);
  }).catch(events.failed);
  return ()=>{
    closed=true;
    requests.off('child_added',join);
    requests.off('child_changed',join);
    requests.off('child_removed',leave);
    for(const node of links.values())node.channel.close();
    links.clear();
    base.remove().catch(()=>{});
  };
}
export function subscribe(item,events){
  const base=liveRef(item.key),request=base.child('requests/'+tab);
  let closed=false,channel;
  const fail=()=>{if(!closed)events.failed();};
  (async()=>{
    const local=await identity();
    if(closed)return;
    const id=token();
    await request.onDisconnect().remove();
    if(closed)return;
    channel=peer(base,id,local,item.pub,null,{...events,failed:fail});
    await request.set({id,pub:local.pub,at:firebase.database.ServerValue.TIMESTAMP});
  })().catch(fail);
  return ()=>{
    closed=true;
    channel?.close();
    request.remove().catch(()=>{});
  };
}
