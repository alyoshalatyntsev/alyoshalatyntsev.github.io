import {$,state as S,fmt,stamp,esc,hour,get,options} from './shared.js?v=20';
import {HIDDEN,SECOND,readout,us} from './core/model.mjs?v=28';
import {hoursIn} from './core/horizon.mjs';
import {PLACES} from './core/places.mjs';
import {readIssue,inputReport} from './data.js?v=28';
import {inputCoverage} from './core/input-coverage.mjs?v=28';
export {inputCoverage};
import {issueCharts} from './timelines.js?v=28';
import {renderAtlas} from './maps.js?v=28';
export {renderScores} from './accuracy.js?v=28';
export {issueCharts,us};
export {chartSnapshot} from './core/chart.mjs?v=26';
let rawURL;
S.places=PLACES;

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
   (r.profiles?' · '+Object.keys(r.profiles.cities).length+' weather profiles':'')+
   (r.status.IQAir?.ok?' · '+r.status.IQAir.count+' IQAir forecasts from the '+stamp(r.status.IQAir.last)+' update':'');
 const counts=Object.entries(r.heat?.counts||{}).sort(([a],[b])=>a.localeCompare(b));
 $('satelliteCounts').hidden=!counts.length;
 $('satelliteCounts').textContent=counts.length?'Heat detections in the 7 days to '+stamp(r.heat.h)+' · '+
   counts.map(([sat,n])=>sat+' '+n.toLocaleString('en-US')).join(' · '):'';
 const run=S.new.runs[r.h];
 const {count,label,items}=inputReport(run,r.status,run.inputs?.coverage??inputCoverage(r));
 $('missingFeeds').hidden=!count;
 $('missingFeeds').textContent=count?[label,...items.map(([name,reason,impact])=>name+' ('+reason+'). '+impact)].join('\n'):'';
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
 $('explainHour').max=hoursIn(S.snapshot);
 explain();
 issueCharts();
 renderAtlas();
}

export async function showDetails(oldBoard,recovered,notify){
 const previous=S.snapshot;
 const needsIssue=S.new.latest&&S.new.h!==S.fresh?.h;
 if(needsIssue)$('saved').disabled=true;
 // Ancillary assets should never prevent the forecast chart from rendering.
 const [outlines,issue]=await Promise.all([
   S.outlines||get('./outlines.json?v=23').catch(()=>null),
   needsIssue?(recovered||readIssue(S.new.h).catch(()=>null)):S.fresh
 ]);
 if(needsIssue){
   const match=issue?.at===S.new.runs[S.new.h]?.at?issue:null;
   if(!S.snapshot||S.snapshot===S.fresh||!S.new.runs[S.snapshot.h])S.snapshot=match;
   S.fresh=match;
   if(!match)notify('The forecast is available. The detailed map file could not be loaded.');
 }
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
   else if(oldBoard!==S.new)sources();
 }
 if(!outlines)notify('Map outlines could not be loaded.');
}

export function setupDetails(notify){
 $('explainHour').oninput=explain;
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
}
