import {$,state as S,finite,fmt,stamp,iso,esc,key,names,color,csv,tabs,ticks,path,hour} from './shared.js';
let pairs=[],models=[];
function plot(scores,metric){
 const el=$('scorePlot'),w=Math.max(270,el.clientWidth),h=w>620?280:216,l=40,b=h-30,r=w-18;
 const values=scores.flatMap(s=>models.map(m=>s[m])).filter(finite);
 if(!values.length){el.innerHTML='<div class="empty">The first forecast needs a later measurement before it can be scored.</div>';return}
 const hi=Math.max(...values,1),lo=Math.min(...values,0),d=ticks(hi-lo),top=Math.ceil(hi/d)*d,bot=Math.floor(lo/d)*d;
 const X=t=>l+(r-l)*(t-1)/23,Y=v=>b-(b-16)*(v-bot)/(top-bot);
 let svg='<svg aria-label="Error in US AQI points by lead time" viewBox="0 0 '+w+' '+h+'">';
 for(let v=bot;v<=top+.00001;v+=d)svg+='<path d="M'+l+' '+Y(v)+' H'+r+'" stroke="'+(v?'#dce4e9':'#8798a4')+'" stroke-dasharray="3 3"/><text x="'+(l-8)+'" y="'+(Y(v)+4)+'" text-anchor="end">'+fmt(v,2)+'</text>';
 for(let v of (w<510?[1,4,7,12,18,24]:[1,3,5,7,9,12,15,18,21,24]))svg+='<text x="'+X(v)+'" y="'+(b+22)+'" text-anchor="middle">'+v+' h</text>';
 for(const m of models){
   const pts=scores.filter(s=>finite(s[m])).map(s=>[s.lead,s[m]]);
   svg+='<path fill="none" stroke="'+color(m)+'" stroke-width="'+(m==='net'?3:1.9)+'" stroke-linejoin="round" d="'+path(pts,X,Y)+'"/>';
   for(const [t,y] of pts)svg+='<circle cx="'+X(t)+'" cy="'+Y(y)+'" r="'+([7,24].includes(t)?4:2.5)+'" fill="'+color(m)+'"><title>'+names(m)+' · '+t+' h · '+y.toFixed(2)+'</title></circle>';
 }
 el.innerHTML=svg+'</svg>';
}
export function renderScores(){
 if($('accuracy').hidden||!S.replay)return;
 tabs('scoreMode',S.score);
 const live=S.score==='live',B=live?S.new:S.replay,metric=$('metric').value;
 models=live?['net','flat','cams']:S.results.models;
 const scores=[];pairs=[];
 for(let lead=1;lead<=24;lead++){
   const rows=[];
   for(const [k,r] of Object.entries(B.runs)){
     const h=Number(k),actual=B.city[h+lead]?.us;
     if(!finite(actual)||!models.every(m=>finite(r.fc[m]?.[lead])))continue;
     rows.push(models.map(m=>r.fc[m][lead]-actual));
     pairs.push([iso(r.at/hour),iso(h+lead),lead,actual,...models.map(m=>r.fc[m][lead])]);
   }
   const item={lead,n:rows.length};
   for(const [j,m] of models.entries()){
     const avg=rows.reduce((s,v)=>s+(metric==='mae'?Math.abs(v[j]):metric==='rmse'?v[j]**2:v[j]),0)/rows.length;
     item[m]=metric==='rmse'?Math.sqrt(avg):avg;
   }
   scores.push(item);
 }
 $('scoreCaption').textContent=(live?'Last 45 days':'5 November to 5 December 2026 · '+S.results.issues+' issue hours')+' · '+pairs.length.toLocaleString('en')+' matched forecast'+(pairs.length===1?'':'s')+'. '+(metric==='bias'?'Positive means the model forecast too high.':'Lower is better.')+' Errors are in US AQI points.';
 $('scoreLegend').innerHTML=models.map(k=>key(k)).join('');
 plot(scores,metric);
 const order=[7,24,1,2,3,4,5,6,...Array.from({length:16},(_,i)=>i+8)];
 $('scoreTable').innerHTML='<table><thead><tr><th>Lead</th><th>Pairs</th>'+models.map(m=>'<th>'+names(m)+'</th>').join('')+'</tr></thead><tbody>'+order.map(t=>{
   const s=scores[t-1],best=Math.min(...models.map(m=>Math.abs(s[m])));
   return '<tr><td>'+t+' h</td><td>'+s.n+'</td>'+models.map(m=>'<td class="'+(Math.abs(s[m])===best?'best':'')+'">'+(finite(s[m])?s[m].toFixed(2):'—')+'</td>').join('')+'</tr>';
 }).join('')+'</tbody></table>';
 $('testNote').textContent=(live?'Only new forecasts saved before their targets are counted. ':'North 1.0 is a retrospective replay. The weights were fixed before this comparison. Earlier project reports had already described some of these dates. ')+
 'Each row uses exactly the same issue and target hours for every model. The target is Beijing’s reported hourly PM₂.₅ mapped to US AQI. IQAir may use different monitors and averaging. Leads count from the start of the issue hour, as on the original site. Missing observations are excluded. Overlapping forecasts are correlated.';
 $('errorsCsv').disabled=!pairs.length;
}
export function initScores(){
 $('scoreMode').onclick=e=>{if(e.target.dataset.v){S.score=e.target.dataset.v;renderScores()}};
 $('metric').onchange=renderScores;
 $('errorsCsv').onclick=()=>csv('Beijing-matched-'+S.score,[['issue_BJT','target_BJT','lead_hours','observed_us',...models.map(names)],...pairs]);
}

