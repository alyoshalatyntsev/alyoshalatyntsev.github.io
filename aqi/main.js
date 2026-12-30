import {$,state as S,fmt,stamp,day,clock,esc,hour,get,options,collectedModels} from './shared.js?v=16';
import {HIDDEN,SECOND,readout,us} from './core/model.mjs';
import {PLACES} from './core/places.mjs';
import {latest,readIssue} from './data.js?v=12';
import {setupCharts,renderChart,lineOptions} from './charts.js?v=16';
import {initScores,renderScores} from './accuracy.js?v=16';
import {issueCharts} from './timelines.js?v=16';
import {renderAtlas} from './maps.js?v=16';
let rawURL,displayHour;
S.places=PLACES;
function notify(msg){$('notice').hidden=!msg;$('notice').textContent=msg}
async function loadReplay(){
 if(S.replay)return;
 const replay=await get('./replay.json');
 const runs={},city={};
 for(const {h,at,fc,cn,pm} of replay){
   runs[h]={at:Date.parse(at+':00+08:00'),fc,mode:'replay'};
   city[h]={us:us(pm),pm,cn};
 }
 S.replay={runs,city};
};
async function load(initial=false){
 const prev=S.new?.h,wasAtEnd=S.cursor===S.end;
 const [live,earlier]=await Promise.all([latest(S.new).catch(()=>null),S.earlier||get('./earlier.json').catch(()=>({city:{},runs:{}}))]);
 const {board:B,status:health,issue,backup}=live||{};
 S.earlier=earlier;
 if(!B?.latest){
   if(!initial&&S.new?.latest){notify('Could not check for a new issue. Showing the last loaded data.');return}
   S.new={runs:{},city:{}};S.points=new Set();S.live=earlier;S.data='replay';
   await loadReplay();$('asof').textContent='Archive only';
   notify('Current readings are unavailable. Showing the archive replay.');return;
 }
 S.new=B;S.live={city:{...earlier.city,...B.city},runs:{...earlier.runs,...B.runs},lines:B.lines};
 S.points=new Set(Object.values(B.lines).flatMap(v=>Object.keys(v)));
 if(!prev||prev!==B.h){
   if(S.data==='live'&&wasAtEnd)S.cursor=null;
   if(!prev){S.data='live';S.cursor=null}
 }
 const run=B.runs[B.h],issued=stamp(run.at/hour),obs=run.obsHour;
 $('asof').textContent=issued;
 $('lastUpdated').hidden=!Number.isFinite(obs);
 if(Number.isFinite(obs))$('lastUpdated').textContent='last updated : '+day(obs)+', '+clock(obs);
 const age=(Date.now()-run.at)/hour,fail=health?.lastFailure;
 const message=Date.now()/hour>=B.h+24?'This forecast has ended. The last run was '+issued+'.':
  age>1.8?'The latest saved run is '+issued+'. Live data may be stale.':
  backup==='saved'?'Could not check for a new forecast. Showing the saved run from '+issued+'.':
  fail?.h>B.h?'The latest collection was incomplete. Showing the last successful issue.':
  obs<B.h?'':
  run.mode==='partial'||run.failed?'Some inputs are missing. See Data sources and units below.':'';
 notify(message);
 return issue;
}
function sources(){
 const r=S.snapshot;
 $('saved').innerHTML=options(Object.entries(S.new.runs).reverse().map(([h,v])=>[h,stamp(v.at/hour)]));
 $('saved').value=r.h;
 if(rawURL)URL.revokeObjectURL(rawURL);
 rawURL=URL.createObjectURL(new Blob([JSON.stringify(r)],{type:'application/json'}));
 $('raw').href=rawURL;$('raw').download='Beijing-'+r.h+'.json';
 const late=S.new.runs[r.h]?.iqairAt;
 $('iqairFile').hidden=!late;
 if(late){
   $('iqairFile').href='https://raw.githubusercontent.com/alyoshalatyntsev/alyoshalatyntsev.github.io/aqi-data/issues/'+r.h+'-iqair.json';
   $('iqairFile').textContent='IQAir forecast saved '+stamp(late/hour);
 }
 $('sourceNote').textContent=stamp(r.at/hour)+' · '+r.count+' locations with PM₂.₅ · '+Object.keys(r.grid).length+' forecast grid locations'+
   (r.status.IQAir?.ok?' · '+r.status.IQAir.count+' IQAir forecasts from the '+stamp(r.status.IQAir.last)+' update':'');
 const missing=Object.entries(r.status).filter(([name,v])=>!v.ok&&!(name==='IQAir'&&late));
 $('missingFeeds').hidden=!missing.length;
 $('missingFeeds').textContent=missing.map(([name,v])=>name+' ('+v.reason+')').join(' · ');
}
function explain(){
 const h=Number($('explainHour').value);
 const r=S.snapshot,detail=r.detail[h];
 const effects=detail.effects;
 const amount=v=>(v>0?'+':'')+fmt(v)+' µg/m³';
 $('lead').textContent=h+' h · '+stamp(r.h+h);
 $('prediction').innerHTML='The forecast is <strong>'+fmt(r.pmfc[h])+' µg/m³ (US AQI '+fmt(r.fc.net[h],0)+')</strong>, compared with '+fmt(r.pmfc[0])+' µg/m³ measured at '+stamp(r.obsHour)+'.';
 const origin=[detail.x?fmt(Math.abs(detail.x))+' km '+(detail.x<0?'west':'east'):'',
               detail.y?fmt(Math.abs(detail.y))+' km '+(detail.y<0?'south':'north'):''].filter(Boolean).join(' and ');
 const places=(detail.sites||[]).map(k=>esc(S.places[k]?.[0])).join(', ');
 $('weights').innerHTML='<p class="prose">For the forecast issued at '+stamp(r.at/hour)+', the model estimates that the air came from '+(origin?origin+' of Beijing':'Beijing')+'. The upwind estimate is '+fmt(detail.upwind)+' µg/m³.'+(places?' Nearby monitors and cities include '+places+'.':'')+'</p>'+
 '<p class="prose">The adjustments are '+amount(effects.transport)+' for transport, '+amount(effects.background)+' for regional and CAMS background, '+amount(effects.trend)+' for recent trends and '+amount(effects.weather)+' for weather. Contributions are rounded. The forecast is bounded between 1 and 650 µg/m³.</p>'+
 '<p class="prose">For each hour the model integrates 100 m and near-surface wind backwards and averages nearby PM₂.₅ readings with inverse squared distance weights. Longer paths and sparse sites can miss changes in emissions or wind. The final layer gives less influence to distant readings when monitor coverage is poor. It cannot provide a reliable prediction interval from these weights alone.</p><p>Each hidden row gives a bias and the nonzero input weights. The readout changes with lead, starting concentration and upwind coverage. The exact calculation is in the model download.</p><pre>'+esc(JSON.stringify({features:detail.inputs,first:HIDDEN,second:SECOND,readout:readout(h+r.h-r.obsHour,detail.inputs.load,detail.support)},null,2))+'</pre>';
}
function showIssue(){
 sources();
 explain();
 issueCharts();
 renderAtlas();
}

async function refresh(){
 if($('reload').disabled||$('saved').disabled)return;
 $('reload').disabled=true;
 const initial=!S.new, previous=S.snapshot, high=S.new?.h,oldBoard=S.new;
 try{
   const recovered=await load(initial);
   if(initial||oldBoard!==S.new){
     S.collected=collectedModels(S.new);
     if(!$('lines').hidden)lineOptions();
   }
   $('loading').hidden=true;
   $('forecast').hidden=false;
   $('dataset').querySelector('[data-v="live"]').disabled=!S.new.latest;
   const now=Math.floor(Date.now()/hour);
   if(initial||oldBoard!==S.new||displayHour!==now)renderChart();
   displayHour=now;
   const needsIssue=S.new.latest&&S.new.h!==S.fresh?.h;
   if(needsIssue)$('saved').disabled=true;
   // Ancillary assets should never prevent the forecast chart from rendering.
   const [archive,outlines,issue]=await Promise.all([
     loadReplay().then(()=>true).catch(()=>false),
     S.outlines||get('./outlines.json').catch(()=>null),
     needsIssue?(recovered||readIssue(S.new.h).catch(()=>null)):S.fresh
   ]);
   if(needsIssue){
     const match=issue?.at===S.new.runs[S.new.h]?.at?issue:null;
     if(!S.snapshot||S.snapshot===S.fresh||!S.new.runs[S.snapshot.h])S.snapshot=match;
     S.fresh=match;
     if(!match)notify('The forecast is available. The detailed map file could not be loaded.');
   }
   $('dataset').querySelector('[data-v="replay"]').disabled=!archive;
   $('accuracy').hidden=!archive&&!S.new.latest;
   renderScores();
   $('atlas').hidden=!S.snapshot||!outlines;
   $('network').hidden=!S.snapshot;
   $('model').hidden=!S.new.latest;
   $('explain').hidden=$('model').querySelector('details').hidden=!S.snapshot;
   if(S.snapshot){
     const newMap=!S.outlines&&outlines;
     S.outlines=outlines;
     $('coverageMaps').hidden=!outlines;
     if(previous!==S.snapshot||newMap){
       showIssue();
       if(!previous&&outlines&&location.hash==='#atlas'&&window.scrollY===0)$('atlas').scrollIntoView();
     }
     else if(high!==S.new.h||oldBoard!==S.new)sources();
   }
   if(!archive||!outlines)notify('Some archived data or map files could not be loaded. Try refreshing.');
 }catch{
   $('loading').hidden=true;
   notify(initial?'Could not load the readings. Please reload the page.':'Refresh failed. The previous issue remains in view.');
 }finally{$('reload').disabled=false;$('saved').disabled=false}
}

setupCharts();initScores();
$('explainHour').oninput=explain;
$('reload').onclick=refresh;
$('saved').onchange=async e=>{
 const h=Number(e.target.value);
 $('saved').disabled=true;
 $('raw').removeAttribute('href');
 try{
   S.snapshot=h===S.fresh?.h?S.fresh:await readIssue(h);
   showIssue();
 }catch{
   notify('This saved issue could not be loaded.');
   sources();
 }finally{$('saved').disabled=false}
};
let timer;
window.addEventListener('resize',()=>{
 clearTimeout(timer);
 timer=setTimeout(()=>{renderChart();renderScores();if(S.snapshot)issueCharts()},110);
});
function poll(){
 if(!document.hidden&&(!S.fresh||(S.data==='live'&&S.cursor===S.end)))refresh();
}
setInterval(poll,300000);
document.addEventListener('visibilitychange',poll);
await refresh();
