import {$,state as S,fmt,stamp,esc,hour,get,options,pair} from './shared.js';
import {HIDDEN,SECOND,readout,us} from './core/model.mjs';
import {PLACES} from './core/places.mjs';
import {latest,readIssue} from './data.js';
import {setupCharts,renderChart} from './charts.js?v=2';
import {initMap,renderMap} from './network.js?v=2';
import {initScores,renderScores} from './accuracy.js?v=2';
let rawURL;
S.places=PLACES;
function notify(msg){$('notice').hidden=!msg;$('notice').textContent=msg}
async function loadReplay(){
 if(S.replay)return;
 const [replay,results]=await Promise.all([get('./replay.json'),get('./results.json')]);
 S.results=results;const runs={},city={};
 for(const {h,at,fc,cn,pm} of replay){
   runs[h]={at:Date.parse(at+':00+08:00'),fc,mode:'replay'};
   city[h]={us:us(pm),pm,cn};
 }
 S.replay={runs,city};
};
async function load(initial=false){
 const prev=S.new?.h,wasAtEnd=S.cursor===S.end;
 const [live,earlier]=await Promise.all([latest(S.new).catch(()=>null),S.earlier||get('./earlier.json')]);
 const {board:B,status:health,issue}=live||{};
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
   if(!S.snapshot||S.snapshot===S.fresh||!B.runs[S.snapshot.h])S.snapshot=issue;
   S.fresh=issue;
 }
 $('asof').textContent=stamp(B.runs[B.h].at/hour);
 const age=(Date.now()-B.runs[B.h].at)/hour,fail=health?.lastFailure;
 const message=age>1.8?'The latest saved run is '+stamp(B.runs[B.h].at/hour)+'. Live data may be stale.':
  fail?.h>B.h?'The latest collection was incomplete. Showing the last successful issue.':
  B.runs[B.h].obsHour<B.h?'The forecast uses a delayed reading from '+stamp(B.runs[B.h].obsHour)+'.':
  B.runs[B.h].mode==='partial'||B.runs[B.h].failed?'Some inputs are missing. See Data sources and units below.':'';
 notify(message);
}
function sources(){
 const r=S.snapshot;
 $('saved').innerHTML=options(Object.entries(S.new.runs).reverse().map(([h,v])=>[h,stamp(v.at/hour)]));
 $('saved').value=r.h;
 if(rawURL)URL.revokeObjectURL(rawURL);
 rawURL=URL.createObjectURL(new Blob([JSON.stringify(r)],{type:'application/json'}));
 $('raw').href=rawURL;$('raw').download='Beijing-'+r.h+'.json';
 $('sourceNote').textContent=r.count+' locations with PM₂.₅ · '+Object.keys(r.grid).length+' forecast grid locations';
 $('sourceTable').innerHTML='<table><thead><tr><th>Source</th><th>Latest hour</th><th>Count</th><th>Result</th></tr></thead><tbody>'+
 Object.entries(r.status).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>'<tr><td>'+esc(k)+'</td><td>'+stamp(v.last)+'</td><td>'+fmt(v.count,0)+'</td><td class="'+(v.ok?'ok':'warn')+'">'+(v.ok?'Received':esc(v.reason))+'</td></tr>').join('')+
 '</tbody></table><p class="note">Counts refer to values for monitor and grid files, reports for weather and traffic, and detections for satellites. A successful empty satellite file means zero detections in the selected area and period.</p>';
}
function explain(h=7){
 const r=S.snapshot,detail=r.detail[h],current=r.pmfc[0];
 const labels={transport:'Upwind pollution',background:'Regional and CAMS background',trend:'Recent trend',weather:'Ventilation and precipitation'};
 const amount=v=>(v>0?'+':'')+fmt(v)+' µg/m³';
 $('explain').innerHTML='<label>Lead time <input id="explainHour" type="range" min="1" max="24" value="'+h+'"> '+h+' h · '+stamp(r.h+h)+'</label><div class="modelCols"><div><h3>PM₂.₅ change</h3>'+
 pair('Measured at '+stamp(r.obsHour),fmt(current)+' µg/m³')+Object.entries(labels).map(([k,label])=>pair(label,amount(detail.effects[k]))).join('')+
 pair('Forecast',fmt(r.pmfc[h])+' µg/m³ · US AQI '+r.fc.net[h])+'</div><div><h3>Origin of the air</h3>'+
 pair(detail.x<0?'West of Beijing':'East of Beijing',fmt(Math.abs(detail.x))+' km')+pair(detail.y<0?'South of Beijing':'North of Beijing',fmt(Math.abs(detail.y))+' km')+pair('Upwind estimate',fmt(detail.upwind)+' µg/m³')+
 '<p class="note">Nearby monitors and cities include '+(detail.sites||[]).map(k=>esc(S.places[k]?.[0])).join(', ')+'.</p></div></div><p class="note">Issued '+stamp(r.at/hour)+'. Contributions are rounded. The forecast is bounded between 1 and 650 µg/m³.</p>';
 $('explainHour').onchange=e=>{explain(+e.target.value);$('explainHour').focus({preventScroll:true})};
 $('weights').innerHTML='<p class="prose">For each hour the model integrates 100 m and near-surface wind backwards and averages nearby PM₂.₅ readings with inverse squared distance weights. Longer paths and sparse sites can miss changes in emissions or wind. The final layer gives less influence to distant readings when monitor coverage is poor. It cannot provide a reliable prediction interval from these weights alone.</p><p>Each hidden row gives a bias and the nonzero input weights. The readout changes with lead, starting concentration and upwind coverage. The exact calculation is in the model download.</p><pre>'+esc(JSON.stringify({features:detail.inputs,first:HIDDEN,second:SECOND,readout:readout(h+r.h-r.obsHour,detail.inputs.load,detail.support)},null,2))+'</pre>';
}
function showIssue(){
 const h=Number($('explainHour')?.value||7);
 sources();
 if(S.geo)renderMap(true);
 explain(h);
}

async function refresh(){
 if($('reload').disabled||$('saved').disabled)return;
 $('reload').disabled=true;
 const initial=!S.new, previous=S.snapshot, high=S.new?.h;
 try{
   await load(initial);
   $('loading').hidden=true;
   $('forecast').hidden=false;
   $('dataset').querySelector('[data-v="live"]').disabled=!S.fresh;
   if(initial||high!==S.new.h)renderChart();
   // Ancillary assets should never prevent the forecast chart from rendering.
   const [archive,geo]=await Promise.all([
     loadReplay().then(()=>true).catch(()=>false),
     S.geo||get('./map.json').catch(()=>null)
   ]);
   $('dataset').querySelector('[data-v="replay"]').disabled=!archive;
   $('accuracy').hidden=!archive;
   if(archive)renderScores();
   $('network').hidden=$('model').hidden=!S.snapshot;
   if(S.snapshot){
     const newMap=!S.geo&&geo;
     S.geo=geo;
     $('map').closest('.mapbox').hidden=$('locations').hidden=!geo;
     $('network').querySelector('.selectors').hidden=!geo;
     if(previous!==S.snapshot||newMap)showIssue();
     else if(high!==S.new.h)sources();
   }
   if(!archive||!geo)notify('Some archived data or map files could not be loaded. Try refreshing.');
 }catch{
   $('loading').hidden=true;
   notify(initial?'Could not load the readings. Please reload the page.':'Refresh failed. The previous issue remains in view.');
 }finally{$('reload').disabled=false}
}

setupCharts();initScores();initMap();
S.showChart=()=>{renderChart();$('forecast').scrollIntoView({block:'start'})};
$('reload').onclick=refresh;
$('saved').onchange=async e=>{
 const h=Number(e.target.value);
 $('saved').disabled=true;
 $('raw').removeAttribute('href');
 try{
   S.snapshot=h===S.fresh.h?S.fresh:await readIssue(h);
   showIssue();
 }catch{
   notify('This saved issue could not be loaded.');
   sources();
 }finally{$('saved').disabled=false}
};
let timer;
window.addEventListener('resize',()=>{
 clearTimeout(timer);
 timer=setTimeout(()=>{renderChart();renderScores();if(S.geo)renderMap()},110);
});
function poll(){
 if(!document.hidden&&!$('lines').open&&(!S.fresh||(S.data==='live'&&S.cursor===S.end)))refresh();
}
setInterval(poll,300000);
document.addEventListener('visibilitychange',poll);
await refresh();
