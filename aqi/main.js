import {$,state as S,stamp,day,clock,hour,get} from './shared.js?v=30';
import {latest,savedChart,rememberChart,validChart,covers,inputReport,readIssue} from './data.js?v=28';
import {setupCharts,renderChart,renderSecondary,lineOptions} from './charts.js?v=31';
import {MAX_LEAD,hoursIn} from './core/horizon.mjs';

let refreshing=false,details,detailsRequest,displayHour;
function notify(msg){$('notice').hidden=!msg;$('notice').textContent=msg}
const inputNotice=$('inputNotice'),reasons=$('inputReasons');
let inputAt,inputStatus,coverage;
function showInputs(B,issue,measure=details?.inputCoverage){
 const run=B.runs[B.h];
 if(inputAt!==run.at){
   inputAt=run.at;
   inputStatus=null;
   coverage=null;
   inputNotice.open=false;
 }
 if(issue?.at===inputAt){
   inputStatus=issue.status;
   // Older issues predate the compact coverage counts.
   if(run.failed&&!run.inputs?.coverage&&measure)coverage??=measure(issue);
 }
 const {count,label,items}=inputReport(run,inputStatus,run.inputs?.coverage??coverage);
 inputNotice.hidden=!count;
 if(!count){inputNotice.open=false;reasons.replaceChildren();return}
 $('inputCount').textContent=label;
 if(!items){reasons.textContent='Loading input details…';return}
 const list=document.createElement('ul');
 for(const [name,reason,impact] of items){
   const row=document.createElement('li'),source=document.createElement('strong');
   source.textContent=name;
   row.append(source,' — '+reason);
   if(impact){
     const note=document.createElement('div');
     note.textContent=impact;
     row.append(note);
   }
   list.append(row);
 }
 reasons.replaceChildren(list);
}
inputNotice.ontoggle=async()=>{
 const B=S.new?.latest?S.new:S.live,at=inputAt;
 if(!inputNotice.open||coverage||B.runs[B.h].inputs?.coverage)return;
 if(!B.runs[B.h].inputs)reasons.textContent='Loading input details…';
 try{
   const [issue,{inputCoverage}]=await Promise.all([readIssue(B.h),import('./core/input-coverage.mjs?v=28')]);
   if(issue.at!==at)throw Error('Different forecast');
   if(inputAt===at)showInputs(S.new?.latest?S.new:B,issue,inputCoverage);
 }catch{
   if(inputAt===at&&!inputStatus&&!B.runs[B.h].inputs)reasons.textContent='Could not load input details. Close and reopen to retry.';
 }
};
function describe(B,health,backup){
 const run=B.runs[B.h],issued=stamp(run.at/hour),obs=run.obsHour;
 showInputs(B,S.fresh);
 $('lastUpdated').hidden=!Number.isFinite(obs);
 if(Number.isFinite(obs))$('lastUpdated').textContent='last updated : '+day(obs)+', '+clock(obs);
 const age=(Date.now()-run.at)/hour,fail=health?.lastFailure;
 const message=Date.now()/hour>=B.h+hoursIn(run)?'This forecast has ended. The last run was '+issued+'.':
  age>1.8?'The latest saved run is '+issued+'. Live data may be stale.':
  backup==='saved'?'Could not check for a new forecast. Showing the saved run from '+issued+'.':
  fail?.h>B.h?'The latest collection was incomplete. Showing the last successful issue.':
  run.mode==='partial'&&run.count<50?'Only '+run.count+' locations reported PM₂.₅.':
  run.mode==='partial'&&obs===B.h&&!run.fc.cams&&inputNotice.hidden?'The Beijing CAMS PM₂.₅ forecast is unavailable.':'';
 notify(message);
}
function reveal(keepPlot=false){
 $('loading').hidden=true;
 $('forecast').hidden=false;
 renderChart(keepPlot);
 displayHour=Math.floor(Date.now()/hour);
}
function showFirst(chart){
 if(S.new||!validChart(chart)||!covers(chart,S.live))return;
 // Don't replace the interactive SVG when the same issue arrives again.
 if(S.live&&covers(S.live,chart))return;
 if(!S.live||S.cursor===S.end)S.cursor=null;
 S.live=chart;
 describe(chart);
 reveal();
}

function loadDetails(){
 return detailsRequest??=import('./details.js?v=30').catch(()=>null);
}
async function replay(){
 const {us}=await import('./core/model.mjs');
 const replay=await get('./replay.json');
 const runs={},city={};
 for(const {h,at,fc,cn,pm} of replay){
   runs[h]={at:Date.parse(at+':00+08:00'),fc,mode:'replay'};
   city[h]={us:us(pm),pm,cn};
 }
 S.replay={runs,city};
 S.new={runs:{},city:{}};S.points=new Set();S.data='replay';
 notify('Current readings are unavailable. Showing the archive replay.');
 reveal();
}

// Keep the archive independent. A slow or missing file must never hold up
// the current chart, including when loading a full board as a fallback.
function withHistory(B,earlier){
 return {h:B.h,origin:earlier?.origin,city:{...earlier?.city,...B.city},runs:{...earlier?.runs,...B.runs},lines:B.lines};
}
function loadHistory(){
 if(S.earlier)return;
 get('./earlier.json').then(earlier=>{
   S.earlier=earlier;
   if(!S.new?.latest)return;
   const start=S.cursor-S.duration;
   const fillsGaps=['runs','city'].some(k=>Object.keys(earlier[k]).some(t=>
     t>=start&&t<=S.cursor+MAX_LEAD&&!S.live[k][t]&&!S.new[k][t]));
   S.live=withHistory(S.new,earlier);
   renderChart(!fillsGaps);
 }).catch(()=>{ /* The recent board remains usable by itself. */ });
}
async function refresh(){
 if(refreshing||$('saved').disabled)return;
 refreshing=true;
 const oldBoard=S.new;
 try{
   loadHistory();
   const live=await latest(oldBoard,S.live,b=>showFirst(withHistory(b,S.earlier))).catch(()=>null);
   const B=live?.board;
   if(!B?.latest||!covers(B,S.live)){
     if(!S.live&&!S.replay)await quick;
     if(S.live){
       notify(oldBoard?'Could not check for a new issue. Showing the last loaded data.':'The forecast is available. Additional data could not be loaded.');
       return;
     }
     if(!S.replay)await replay();
   }else{
     const changed=oldBoard!==B;
     if(changed){
       const keep=S.live&&covers(S.live,B)&&S.data==='live'&&S.cursor-S.duration>=B.h-72;
       if(!S.live||S.cursor===S.end)S.cursor=null;
       S.new=B;
       S.live=withHistory(B,S.earlier??S.live);
       S.data='live';
       reveal(!!keep);
     }else if(displayHour!==Math.floor(Date.now()/hour))reveal();
     describe(B,live.status,live.backup);
   }
   if(!details){
     details=await loadDetails();
     if(!details){notify('The additional charts could not be loaded.');return}
     details.setupDetails(notify);
     renderSecondary(details);
   }
   if(B&&B!==oldBoard){
     S.points=new Set(Object.values(B.lines).flatMap(v=>Object.keys(v)));
     rememberChart(details.chartSnapshot(B,S.earlier??S.live));
     if(!$('lines').hidden)lineOptions();
   }
   await details.showDetails(oldBoard,live?.issue,notify);
   if(B&&S.fresh?.h===B.h)showInputs(B,S.fresh);
 }catch{
   $('loading').hidden=true;
   notify(S.live?'Could not load additional data. The forecast remains in view.':'Could not load the readings. Please reload the page.');
 }finally{refreshing=false;$('saved').disabled=false}
}

setupCharts();
let timer;
window.addEventListener('resize',()=>{
 clearTimeout(timer);
 timer=setTimeout(()=>{renderChart();if(S.snapshot)details.issueCharts()},110);
});
function poll(){
 if(!document.hidden&&(!S.fresh||(S.data==='live'&&S.cursor===S.end)))refresh();
}
setInterval(poll,300000);
document.addEventListener('visibilitychange',poll);

// The cached and network versions use the same interactive chart. Give
// the small response a head start, but never wait on a stalled request.
showFirst(savedChart());
const quick=Promise.resolve(window.firstAQI).then(chart=>{
 if(!S.new&&validChart(chart)&&covers(chart,S.live)){
   showFirst(chart);
   rememberChart(chart);
 }
});
function startBackground(){
 loadDetails();
 refresh();
}
Promise.race([quick,new Promise(resolve=>setTimeout(resolve,600))]).then(()=>{
 if(document.hidden||!S.live)startBackground();
 else requestAnimationFrame(()=>setTimeout(startBackground,0));
});
