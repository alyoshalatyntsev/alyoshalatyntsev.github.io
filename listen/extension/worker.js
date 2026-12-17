const pages=['https://www.youtube.com/*','https://music.youtube.com/*','https://m.youtube.com/*'];
const isVideo=tab=>{
  if(!tab.url || tab.incognito || tab.discarded)return false;
  const {hostname,pathname,searchParams}=new URL(tab.url);
  return hostname==='music.youtube.com' || pathname==='/watch'&&searchParams.has('v') || /^\/(shorts|live)\/[\w-]+/.test(pathname);
};
// Executed in the isolated world of the selected YouTube tab. Never reads audio or video data.
function sample(action,pos,expectedID){
  const url=new URL(location.href);
  // YouTube Music keeps playing when its tab navigates back to an album or the library.
  const music=location.hostname==='music.youtube.com';
  const link=music && document.querySelector('ytmusic-player-bar a[href*="watch?v="]')?.href;
  const id=(link && new URL(link).searchParams.get('v')) || url.searchParams.get('v') || location.pathname.split('/')[2];
  if(!/^[\w-]{11}$/.test(id||''))return;
  const player=document.querySelector('#movie_player, .html5-video-player');
  if(player?.classList.contains('ad-showing') || player?.classList.contains('ad-interrupting'))return {ad:true};
  const videos=[...document.querySelectorAll('video.html5-main-video, #movie_player video, video')];
  const v=videos.find(v=>!v.paused&&!v.ended&&v.readyState>1)||videos.find(v=>(music||v.offsetWidth)&&v.readyState>0);
  if(!v || v.ended || v.readyState<1)return;
  if(id===expectedID){
    if(action==='seek' && Number.isFinite(pos))v.currentTime=Math.min(v.duration,Math.max(0,pos));
    if(action==='pause')v.pause();
    if(action==='play')v.play().catch(()=>{});
  }
  const text=s=>document.querySelector(s)?.textContent?.trim()||'';
  const title=text('ytmusic-player-bar .title, ytd-watch-metadata h1')||document.title.replace(/^(\(\d+\) )?/,'').replace(/ - YouTube( Music)?$/,'');
  const author=text('ytmusic-player-bar .byline a, #owner ytd-channel-name a, #upload-info #channel-name a');
  return {type:'youtube',id,title:title.slice(0,140),author:author.slice(0,64),pos:v.currentTime,
          duration:Number.isFinite(v.duration)?v.duration:0,playing:!v.paused && !v.ended,rate:v.playbackRate};
}
chrome.runtime.onConnect.addListener(port=>{
  if(port.name!=='listen'||!port.sender?.url?.startsWith('https://alyoshalatyntsev.github.io/listen/')){port.disconnect();return;}
  let interval,active=false,source,videoID,miss=0,polling=false,command;
  function close(){active=false;clearInterval(interval);}
  async function poll(){
    if(!active||polling)return;
    polling=true;
    try{
      const candidates=(await chrome.tabs.query({url:pages})).filter(isVideo)
        .sort((a,b)=>rank(b)-rank(a)||(b.lastAccessed||0)-(a.lastAccessed||0));
      function rank(t){return (t.audible?16:0)+(t.active?4:0)+(t.id===source?2:0);}
      let paused=null,chosen=null;
      for(const candidate of candidates){
        if(!active)return;
        if(!candidate.audible && candidate.id!==source && !candidate.active && source!=null)continue;
        const control=candidate.id===source?command:null;
        if(control)command=null;
        const results=await chrome.scripting.executeScript({
          target:{tabId:candidate.id},func:sample,
          args:[control?.action||'',control?.pos??0,videoID||'']
        }).catch(()=>[]);
        const item=results?.[0]?.result;
        if(!item)continue;
        if(item.ad && candidate.id===source){
          if(active)port.postMessage({type:'ad'});
          return;
        }
        if(item.playing){chosen={source:candidate.id,item};break;}
        if(candidate.id===source && item.id===videoID)paused={source,item};
      }
      if(!active)return;
      const entry=chosen||paused;
      if(entry){
        source=entry.source;videoID=entry.item.id;miss=0;
        port.postMessage({type:'sample',item:entry.item});
      } else if(source!=null && ++miss>5){
        port.postMessage({type:'closed'});close();
      } else port.postMessage({type:'waiting'});
    } catch {
      if(active)port.postMessage({type:'waiting'});
    } finally {polling=false;}
  }
  port.onMessage.addListener(m=>{
    if(m.action==='start' && !active){active=true;interval=setInterval(poll,1000);poll();}
    if(active && ['pause','play','seek'].includes(m.action)){command=m;poll();}
  });
  port.onDisconnect.addListener(close);
});
