import {$,state as S,fmt,stamp,esc,hour,get,options,pair} from './shared.js';
import {HIDDEN,SECOND,readout,us} from './core/model.mjs';
import {PLACES} from './core/places.mjs';
import {latest,readIssue} from './data.js';
import {setupCharts,renderChart} from './charts.js';
import {initMap,renderMap} from './network.js';
import {initScores,renderScores} from './accuracy.js';
const pages=['forecast','network','accuracy','model','sources'];
let routeId=0,rawURL;
S.places=PLACES;
function notify(msg){$('notice').hidden=!msg;$('notice').textContent=msg}
S.loadReplay=async()=>{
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
   await S.loadReplay();$('asof').textContent='Archive only';
   notify('The live archive has no accessible issue yet. Showing the historical replay.');return;
 }
 S.new=B;S.live={city:{...earlier.city,...B.city},runs:{...earlier.runs,...B.runs},lines:B.lines};
 S.points=new Set(Object.values(B.lines).flatMap(v=>Object.keys(v)));
 if(!prev||prev!==B.h){
   if(S.data==='live'&&wasAtEnd)S.cursor=null;
   if(!prev)S.data='live';
   S.fresh=S.snapshot=issue;
 }
 $('asof').textContent=stamp(B.runs[B.h].at/hour);
 const age=(Date.now()-B.runs[B.h].at)/hour,fail=health?.lastFailure;
 const message=age>1.8?'The latest saved run is '+stamp(B.runs[B.h].at/hour)+'. Live data may be stale.':
  fail?.h>B.h?'The latest collection was incomplete. Showing the last successful issue.':
  B.runs[B.h].obsHour<B.h?'The forecast uses a delayed reading from '+stamp(B.runs[B.h].obsHour)+'.':
  B.runs[B.h].mode==='partial'||B.runs[B.h].failed?'Some inputs are missing. Check Data for source status.':'';
 notify(message);
}
function sources(){
 const r=S.snapshot;
 $('saved').innerHTML=options(Object.entries(S.new.runs).reverse().map(([h,v])=>[h,stamp(v.at/hour)]));
 $('saved').value=r.h;
 if(rawURL)URL.revokeObjectURL(rawURL);
 rawURL=URL.createObjectURL(new Blob([JSON.stringify(r)],{type:'application/json'}));
 $('raw').href=rawURL;$('raw').download='Beijing-'+r.h+'.json';
 $('sourceNote').textContent='Saved '+stamp(r.at/hour)+' · '+r.count+' locations with PM₂.₅ · '+Object.keys(r.grid).length+' forecast grid locations. The download includes every stored input, forecast and model contribution for this issue.';
 $('sourceTable').innerHTML='<table><thead><tr><th>Source</th><th>Latest hour</th><th>Count</th><th>Result</th></tr></thead><tbody>'+
 Object.entries(r.status).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>'<tr><td>'+esc(k)+'</td><td>'+stamp(v.last)+'</td><td>'+fmt(v.count,0)+'</td><td class="'+(v.ok?'ok':'warn')+'">'+(v.ok?'Received':esc(v.reason))+'</td></tr>').join('')+
 '</tbody></table><p class="note">Counts refer to values for monitor and grid files, reports for weather and traffic, and detections for satellites. A successful empty satellite file means zero detections in the selected area and period.</p>';
}
function explain(h=7){
 const r=S.fresh,detail=r.detail[h],current=r.pmfc[0];
 const labels={transport:'Upwind pollution',background:'Regional and CAMS background',trend:'Recent trend',weather:'Ventilation and precipitation'};
 const amount=v=>(v>0?'+':'')+fmt(v)+' µg/m³';
 $('explain').innerHTML='<h2>Forecast for '+stamp(r.h+h)+'</h2><label>Lead time <input id="explainHour" type="range" min="1" max="24" value="'+h+'"> '+h+' h</label><div class="modelCols"><div><h3>PM₂.₅ change</h3>'+
 pair('Measured at '+stamp(r.obsHour),fmt(current)+' µg/m³')+Object.entries(labels).map(([k,label])=>pair(label,amount(detail.effects[k]))).join('')+
 pair('Forecast',fmt(r.pmfc[h])+' µg/m³ · US AQI '+r.fc.net[h])+'</div><div><h3>Origin of the air</h3>'+
 pair('East of Beijing',fmt(detail.x)+' km')+pair('North of Beijing',fmt(detail.y)+' km')+pair('Upwind estimate',fmt(detail.upwind)+' µg/m³')+
 '<p class="note">Nearest monitors and city means include '+(detail.sites||[]).map(k=>esc(S.places[k]?.[0])).join(', ')+'.</p></div></div><p class="note">Contributions are rounded. The forecast is bounded between 1 and 650 µg/m³. Issued '+stamp(r.at/hour)+'.</p>';
 $('explainHour').onchange=e=>{explain(+e.target.value);$('explainHour').focus({preventScroll:true})};
 $('weights').innerHTML='<p class="prose">For each hour the model integrates 100 m and near-surface wind backwards and averages nearby PM₂.₅ readings with inverse squared distance weights. Longer paths and sparse sites can miss changes in emissions or wind. The final layer gives less influence to distant readings when monitor coverage is poor. It cannot provide a reliable prediction interval from these weights alone.</p><p>Each hidden row gives a bias and the nonzero input weights. The readout changes with lead, starting concentration and upwind coverage. The exact calculation is in the model download.</p><pre>'+esc(JSON.stringify({features:detail.inputs,first:HIDDEN,second:SECOND,readout:readout(h+r.h-r.obsHour,detail.inputs.load,detail.support)},null,2))+'</pre>';
}
async function route(){
 const id=++routeId;
 const page=pages.includes(location.hash.slice(1))?location.hash.slice(1):'forecast';
 pages.forEach(k=>$(k).hidden=k!==page);
 document.querySelectorAll('nav a').forEach(n=>{n.classList.toggle('active',n.hash==='#'+page);if(n.hash==='#'+page)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current')});
 $('loading').hidden=true;
 if(page==='forecast')renderChart();
 if(page==='accuracy'){await S.loadReplay();if(id===routeId)renderScores()}
 if(['network','sources','model'].includes(page)&&!S.snapshot){notify('This view needs a live issue. The forecast replay and archive test are available.');return}
 if(page==='network'){S.geo??=await get('./map.json');if(id===routeId)renderMap(true)}
 if(page==='sources')sources();
 if(page==='model')explain();
}
async function refresh(){
 if($('reload').disabled)return;
 $('reload').disabled=true;
 try{await load();await route()}catch{notify('Refresh failed. The previous issue remains in view.')}finally{$('reload').disabled=false}
}
function bind(){
 setupCharts();initScores();initMap();
 $('reload').onclick=refresh;
 $('saved').onchange=async e=>{
   const h=Number(e.target.value);
   $('saved').disabled=$('useIssue').disabled=true;
   try{S.snapshot=h===S.fresh.h?S.fresh:await readIssue(h)}
   catch{notify('This issue could not be loaded.')}
   finally{$('saved').disabled=$('useIssue').disabled=false;sources()}
 };
 $('useIssue').onclick=()=>{location.hash='network'};
 window.addEventListener('hashchange',()=>{route().catch(e=>notify(e.message));window.scrollTo(0,0)});
 let timer;
 window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(()=>{renderChart();renderScores();if(S.geo)renderMap()},110)});
 const poll=()=>{if(!document.hidden&&!$('lines').open&&(!S.fresh||(S.data==='live'&&!$('forecast').hidden&&S.cursor===S.end)))refresh()};
 setInterval(poll,300000);
 document.addEventListener('visibilitychange',poll);
}
bind();
try{await load(true);await route()}catch(e){$('loading').hidden=true;notify(e.message+' · Please refresh to try again.')}

