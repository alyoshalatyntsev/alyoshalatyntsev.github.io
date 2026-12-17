// One port per opted-in Listen tab. Leaving the page releases the source.
let port;
const notify=data=>window.postMessage({from:'listen-extension',...data},location.origin);
function closePort(){
  const p=port;
  port=null;
  p?.disconnect();
}
window.addEventListener('message',event=>{
  if (event.source!==window || event.origin!==location.origin || event.data?.from!=='listen-room')return;
  const {action,pos}=event.data;
  if(action==='hello'){notify({type:'ready'});return;}
  if(action==='stop'){closePort();return;}
  if(action==='start'){
    closePort();
    const p=chrome.runtime.connect({name:'listen'});
    port=p;
    p.onMessage.addListener(m=>{if(port===p)notify(m);});
    p.onDisconnect.addListener(()=>{
      if(port!==p)return;
      port=null;
      notify({type:'closed'});
    });
  }
  if(port && ['start','ping','pause','play','seek'].includes(action))port.postMessage({action,pos});
});
window.addEventListener('pagehide',closePort);
notify({type:'ready'});
