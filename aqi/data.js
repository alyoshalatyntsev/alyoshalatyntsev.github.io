// Public, read-only endpoints. The rolling index already contains every
// predicted value. A large, separately cached map file must never gate it.
const repo='alyoshalatyntsev/alyoshalatyntsev.github.io';
const raw='https://raw.githubusercontent.com/'+repo+'/aqi-data/';
const api='https://api.github.com/repos/'+repo+'/contents/';
const mirror='https://cdn.jsdelivr.net/gh/'+repo+'@aqi-data/';
const hour=3600000, cacheKey='beijing-aqi-board-v1',chartKey='beijing-aqi-chart-v1';
const complete=fc=>Array.isArray(fc?.net)&&fc.net.length===25&&fc.net.every(Number.isFinite);
const validBoard=b=>Number.isInteger(b?.h)&&b.latest===b.h&&complete(b.runs?.[b.h]?.fc)&&
  Number.isFinite(b.runs[b.h].at)&&Math.floor(b.runs[b.h].at/hour)===b.h&&!!b.lines&&!!b.city;
const validIssue=(s,h)=>s?.h===h&&complete(s.fc)&&Math.floor(s.at/hour)===h&&!!s.history&&!!s.grid;

// A compact chart cannot stand in for the full board in the refresh or
// recovery paths. Only show it while the issued prediction is still valid.
export function validChart(b,now=Math.floor(Date.now()/hour)){
  const h=b?.h,r=b?.runs?.[h];
  return Number.isInteger(h)&&h<=now&&now<h+24&&complete(r?.fc)&&Math.floor(r.at/hour)===h&&
    Number.isInteger(r.obsHour)&&r.obsHour<=h&&Number.isFinite(b.city?.[r.obsHour]?.us)&&
    Object.values(b.runs).every(run=>run?.fc&&Object.values(run.fc).every(v=>v==null||Array.isArray(v)&&v.length<=25));
}
export function covers(next,current){
  if(!current)return true;
  if(!next)return false;
  if(next.h!==current.h)return next.h>current.h;
  const a=next.runs[next.h],b=current.runs[current.h];
  return a.at===b.at&&(a.readingsAt||0)>=(b.readingsAt||0)&&(a.iqairAt||0)>=(b.iqairAt||0);
}
export function savedChart(){
  try{
    const b=JSON.parse(localStorage.getItem(chartKey));
    if(validChart(b))return b;
  }catch{ /* Storage is optional. */ }
  return lastGood(Math.floor(Date.now()/hour));
}
export function rememberChart(chart){
  if(!validChart(chart))return;
  try{localStorage.setItem(chartKey,JSON.stringify(chart))}catch{ /* Storage is optional. */ }
}

async function request(url,headers,valid,refresh=false,timeout=6000){
  const response=await fetch(url,{headers,cache:refresh?'no-store':'default',
    credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(timeout)});
  if(!response.ok)throw Error('HTTP '+response.status);
  const value=await response.json();
  if(!valid(value))throw Error('Unexpected forecast data');
  return value;
}
async function read(path, valid, version='') {
  const timeout=path==='status.json'?2500:6000;
  try{
    return await request(raw+path+(version?'?v='+version:''),{},valid,!!version,timeout);
  }catch{
    return request(api+path+'?ref=aqi-data',{Accept:'application/vnd.github.raw+json'},valid,!!version,timeout);
  }
}
export async function readIssue(h){
  if(!Number.isInteger(h))throw Error('Invalid issue hour');
  return read('issues/'+h+'.json',s=>validIssue(s,h));
}

function lastGood(now){
  try{
    const b=JSON.parse(localStorage.getItem(cacheKey));
    if(validBoard(b)&&b.h<=now&&b.h+24>now)return b;
  }catch{ /* Storage can be disabled or cleared. */ }
}
function remember(b){
  try{localStorage.setItem(cacheKey,JSON.stringify(b))}catch{ /* Private mode or quota. */ }
}

// Only try the public CDN for uniquely named, immutable hourly files. An
// aggressively cached status.json or board.json could be many hours old.
async function recover(cached,status,now){
  const last=status?.last??now;
  for(const h of [last,last-1]){
    if(h<=cached?.h||h>now||h+24<=now)break;
    try{
      const path='issues/'+h+'.json';
      const issue=await request(mirror+path,{},s=>validIssue(s,h));
      const {merge}=await import('./core/archive.mjs');
      const board=merge(cached,issue);
      if(!validBoard(board))continue;
      board.recovered=true;
      remember(board);
      return {board,status,issue,backup:'mirror'};
    }catch{ /* The current hour may not have been published yet. */ }
  }
  if(cached?.h+24>now)return {board:cached,status,backup:'saved'};
  throw Error('No current forecasts available');
}

export async function latest(previous,preview,onBoard){
  const now=Math.floor(Date.now()/hour),version=Math.floor(Date.now()/300000);
  const cached=previous?.latest?previous:lastGood(now);
  const first=!previous?.latest;
  const health=read('status.json',v=>Number.isInteger(v.last),version).catch(()=>null);
  const candidate=first?await read('board.json',validBoard,version).catch(()=>null):null;
  // If the compact file is unavailable, the full board can paint immediately
  // while the independent status check looks for late readings.
  if(candidate&&candidate.h>=(cached?.h??0))onBoard?.(candidate);
  const status=await health;
  const updated=b=>covers(b,preview)&&(!status||b?.h>status.last||['iqairAt','readingsAt'].every(
    key=>!status[key]||b?.runs?.[status.last]?.[key]===status[key]));
  if(status&&previous?.latest>=status.last&&!previous.recovered&&updated(previous))return {board:previous,status};
  if(first&&!candidate)return recover(cached,status,now);
  try{
    const low=Math.max(status?.last??0,cached?.h??0);
    const rev=preview?.runs?.[preview.h];
    const revision=Math.max(status?.iqairAt||0,status?.readingsAt||0,rev?.readingsAt||0,rev?.iqairAt||0,rev?.at||0)||status?.last||version;
    const board=candidate?.h>=low&&updated(candidate)?candidate:await read('board.json',b=>validBoard(b)&&b.h>=low&&updated(b),revision);
    remember(board);
    return {board,status};
  }catch{
    return recover(cached,status,now);
  }
}
