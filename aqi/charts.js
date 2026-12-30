import {$,state as S,day,clock,stamp,iso,finite,fmt,tabs,esc,spec,key,color,names,path,csv,clamp,ticks,hour} from './shared.js';
import {us} from './core/model.mjs';
const types={us:['net','transport','flat','cams','astra2','iqair','astra','fable','oldwind'],cn:['tianqi','caiyun'],wind:['w10','w100']};
const titles={us:'US AQI from PM₂.₅',cn:'China AQI',wind:'Wind speed, m/s'};
const overlays=['#994862','#437576','#7259a1','#80662a','#5a809e'];
let timer,display=[];
const span=()=>S.horizon==='custom'?clamp(parseInt($('custom').value)||12,1,24):+S.horizon;
const base=()=>S.data==='live'?S.live:S.replay;
function build(p){
 const {city,runs,lines}=base(),a=S.cursor-S.duration,b=S.cursor+span(),all=[];
 function obs(k,fn,label=names(k),ink=color(k),dash=false){
   const pts=[];for(let t=a;t<=b;t++){let y=fn(t);if(finite(y))pts.push([t,y])}
   if(pts.length)all.push({id:k,k,label,ink,pts,obs:true,dash});
 }
 if(p==='wind'){obs('analysis',t=>city[t]?.w100);obs('ground',t=>city[t]?.ground,undefined,undefined,true)}
 else{
   obs('actual',t=>city[t]?.[p]);
   let i=0;
   for(const id of S.stations){obs(id,t=>p==='us'?us(lines?.[t]?.[id]?.[0]):lines?.[t]?.[id]?.[1],S.places[id][0],overlays[i++%overlays.length],true)}
 }
 const samples=Object.keys(runs).map(Number).filter(t=>t>=a&&t<=S.cursor).sort((a,b)=>b-a);
 for(const k of types[p]){
   if(!S.selected.has(k))continue;
   let last=Infinity;
   for(const t of samples){
     const r=runs[t],v=r.fc[k];
     if(!v||last-t<S.stride)continue;
     const pts=v.slice(0,span()+1).map((y,i)=>[t+i,y]).filter(q=>finite(q[1]));
     if(pts.length<2)continue;
     if(pts[0][0]===t+1&&finite(city[t]?.[p])&&['astra2','astra','oldwind','fable'].includes(k))pts.unshift([t,city[t][p]]);
     all.push({id:k+'-'+t,k,label:names(k),ink:color(k),pts,issue:t,at:r.at,latest:last===Infinity,legacy:r.mode==='archive'});
     last=t;
   }
 }
 return all;
}
function plot(p,lines){
 const div=$('plot-'+p),width=Math.max(270,div.clientWidth),narrow=width<620;
 const a=S.cursor-S.duration,b=S.cursor+span(),top=28,H=p==='wind'?150:p==='cn'?202:250;
 const left=narrow?32:42,right=width-(narrow?13:105),bottom=H-7;
 const X=t=>left+(right-left)*(t-a)/(b-a);
 const threshold={us:100,cn:50}[p];
 const max=lines.reduce((m,l)=>l.pts.reduce((v,q)=>Math.max(v,q[1]),m),threshold||3);
 const step=ticks(max),maxY=Math.max(step,Math.ceil(max*1.03/step)*step),Y=y=>bottom-(bottom-top)*y/maxY;
 const highlight=S.pins.size>0;
 let svg='<svg role="img" aria-label="'+titles[p]+' over time" viewBox="0 0 '+width+' '+(H+31)+'">';
 const rule=(x,y,x2,y2,stroke,dash='')=>'<path d="M'+x+' '+y+' L'+x2+' '+y2+'" stroke="'+stroke+'" stroke-dasharray="'+dash+'"/>';
 const text=(x,y,txt,anchor='start',cls='',fill='')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" class="'+cls+'" '+(fill?'style="fill:'+fill+'"':'')+'>'+esc(txt)+'</text>';
 svg+='<rect x="'+X(S.cursor)+'" y="'+top+'" width="'+(right-X(S.cursor))+'" height="'+(bottom-top)+'" fill="#f3f8fa"/>';
 for(let v=0;v<=maxY+.0001;v+=step){
   svg+=rule(left,Y(v),right,Y(v),v?'#d9e0e5':'#82909a',v?'3 3':'')+text(left-7,Y(v)+4,fmt(v,2),'end');
 }
 const interval=[1,2,3,4,6,8,12,24,48,72].find(i=>(right-left)*i/(b-a)>=(narrow?60:76))||72;
 for(let t=a;t<=b;t++){
   if((t+8)%interval!==0)continue;
   const isDay=(t+8)%24===0;
   svg+=rule(X(t),bottom,X(t),bottom+5,'#8e9ba4')+text(clamp(X(t),left,right-12),bottom+22,isDay?day(t):clock(t),'middle',isDay?'label':'');
 }
 if(threshold){
   svg+=rule(left,Y(threshold),right,Y(threshold),'#c94752','5 3')+text(left+4,Y(threshold)-5,(narrow?'':p==='us'?'US ':'China ')+'AQI '+threshold,'start','guide label','#bb374a');
 }
 svg+=rule(X(S.cursor),top-6,X(S.cursor),bottom,'#273949')+text(X(S.cursor),16,S.data==='live'&&S.cursor===S.end&&Date.now()/hour-S.cursor<2?'Now':'Cutoff','middle','label','#1a3446');
 const labels=[];
 const ordered=[...lines].sort((a,b)=>(a.obs?2:a.latest?1:0)-(b.obs?2:b.latest?1:0));
 for(const l of ordered){
   const pin=S.pins.has(l.id),prominent=l.obs||pin||l.latest;
   const opacity=pin?1:highlight?(l.obs?.77:.13):l.obs?1:l.latest?.98:.56;
   const sw=pin?3.5:l.obs?(l.dash?1.8:2.8):l.latest?2.45:1.55;
   let d=path(l.pts,X,Y),stroke=l.ink;
   if(!l.obs&&!pin&&!l.latest){
    const id='grad-'+p+'-'+l.id;
    svg+='<defs><linearGradient id="'+id+'" gradientUnits="userSpaceOnUse" x1="'+X(l.issue)+'" x2="'+X(l.pts.at(-1)[0])+'"><stop stop-color="'+l.ink+'"/><stop offset="1" stop-color="'+l.ink+'" stop-opacity=".24"/></linearGradient></defs>';
    stroke='url(#'+id+')';
   }
   svg+='<g opacity="'+opacity+'"><path stroke="'+stroke+'" stroke-width="'+sw+'" fill="none" stroke-linejoin="round" stroke-linecap="round" d="'+d+'" '+(l.dash?'stroke-dasharray="5 3"':'')+'/>';
   const [u,v]=l.pts[0],end=l.pts.at(-1);
   if(!l.obs||l.pts.length===1)svg+='<circle cx="'+X(u)+'" cy="'+Y(v)+'" r="'+(prominent?3.3:2.1)+'" fill="'+l.ink+'" stroke="#fff" stroke-width=".8"/>';
   for(let i=1;i<l.pts.length;i++)if(l.pts[i][0]-l.pts[i-1][0]>1)svg+='<circle cx="'+X(l.pts[i][0])+'" cy="'+Y(l.pts[i][1])+'" r="2" fill="'+l.ink+'"/>';
   if(l.obs||l.latest)svg+='<circle cx="'+X(end[0])+'" cy="'+Y(end[1])+'" r="3" fill="'+l.ink+'" stroke="white"/>';
   if(!narrow&&l.latest&&end[0]>=b-1&&!l.legacy&&(!highlight||pin))labels.push({y:Y(end[1]),name:l.k==='w100'?'100 m':l.k==='w10'?'10 m':l.label,ink:l.ink});
   svg+='</g>';
 }
 labels.sort((a,b)=>a.y-b.y);let prev=top-18;
 labels.forEach((v,i)=>{const y=Math.min(bottom+2-16*(labels.length-i-1),Math.max(v.y,prev+16));prev=y;svg+=rule(right+2,v.y,right+9,y,v.ink)+text(right+12,y+4,v.name,'start','label',v.ink)});
 svg+='<g class="cursor"></g></svg>';
 div.innerHTML=svg+'<div class="hoverbox" hidden></div>';
 const box=div.querySelector('.hoverbox'),cur=div.querySelector('.cursor');
 let focusHour=S.cursor;
 function show(t,y,click){
   focusHour=t;
   const found=[];
   for(const l of lines){
     const pt=l.pts.find(pt=>pt[0]===t);
     if(pt)found.push({l,v:pt[1],dist:y==null?0:Math.abs(Y(pt[1])-y)});
   }
   found.sort((x,y)=>x.dist-y.dist);
   const closest=found[0]?.l;
   if(click&&closest&&found[0].dist<21){
     if(S.pins.has(closest.id))S.pins.delete(closest.id);else S.pins.add(closest.id);
     renderChart();return;
   }
   cur.innerHTML=rule(X(t),top,X(t),bottom,'#586b7d','2 3')+found.slice(0,4).map(({l,v})=>'<circle cx="'+X(t)+'" cy="'+Y(v)+'" r="4" fill="'+l.ink+'" stroke="white" stroke-width="1.5"/>').join('');
   box.innerHTML='<b>'+stamp(t)+'</b>'+found.slice(0,5).map(({l,v})=>'<div><span style="color:'+l.ink+'">'+esc(l.label)+(l.obs?'':' · +'+(t-l.issue)+' h')+'</span><b>'+fmt(v)+'</b></div>').join('')+(closest&&!closest.obs?'<small>Issued '+stamp(closest.at/hour)+'</small>':found.length?'':'<small>No reading</small>');
   box.hidden=false;box.style.top='12px';box.style.left=clamp(X(t)+(X(t)>width*.52?-box.offsetWidth-9:10),0,width-box.offsetWidth)+'px';
 }
 function hover(e,click=false){
   const r=div.getBoundingClientRect();
   const t=Math.round(a+clamp((e.clientX-r.left-left)/(right-left),0,1)*(b-a));
   show(t,e.clientY-r.top,click);
 }
 div.onpointermove=e=>hover(e);div.onpointerdown=e=>hover(e);div.onclick=e=>hover(e,true);
 function clear(){box.hidden=true;cur.innerHTML=''}
 div.onpointerleave=clear;div.onblur=clear;
 div.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(clamp(focusHour+(e.key==='ArrowRight'?1:-1),a,b),null,false)}else if(e.key==='Escape')clear()};
}
function summary(){
 const B=base(),t=S.cursor;
 const last=Object.keys(B.city).map(Number).filter(h=>h<=t&&finite(B.city[h].us)).at(-1);
 const o=B.city[last]||{};
 const issued=Object.keys(B.runs).map(Number).filter(h=>h<=t&&B.runs[h].fc.net).at(-1);
 const fc=B.runs[issued]?.fc.net||[];
 const stat=(v,k,n,future=false)=>'<div class="stat '+(future?'future':'')+'"><strong>'+fmt(v)+'</strong><span>'+k+'</span><small>'+n+'</small></div>';
 $('summary').innerHTML=stat(o.us,'US AQI',finite(o.pm)?fmt(o.pm)+' µg/m³ PM₂.₅':stamp(last))+stat(o.cn,'China AQI',stamp(last))+[7,24].map(h=>stat(fc[h],'US AQI · +'+h+' h',finite(issued)?stamp(issued+h):'No forecast',true)).join('');
 const lag=finite(issued)&&issued<t?' Last available model run at '+stamp(issued)+'.':'';
 $('guide').innerHTML=(S.data==='replay'?'Replay of saved inputs. ':'')+'Each coloured line starts at its issue hour and runs up to '+span()+' hours. Dark lines show measurements. Tap a line to pin it.'+lag+(S.pins.size?' <button id="unpin">Clear pins</button>':'');
 if($('unpin'))$('unpin').onclick=()=>{S.pins.clear();renderChart()};
}
export function renderChart(){
 if($('forecast').hidden||!base())return;
 for(const [id,v] of [['panel',S.panel],['dataset',S.data],['horizon',S.horizon]])tabs(id,v);
 $('customWrap').hidden=S.horizon!=='custom';
 const B=base(),ts=Object.keys(B.runs).map(Number);
 S.end=Math.max(...ts);S.start=Math.min(...ts);
 S.cursor=clamp(S.cursor??S.end,S.start,S.end);
 Object.assign($('cursor'),{min:S.start,max:S.end,value:S.cursor});$('clock').textContent=stamp(S.cursor);
 summary();display=[];
 const panels=S.panel==='both'?['us','cn']:[S.panel];
 if(S.data==='live')panels.push('wind');
 $('charts').innerHTML=panels.map(p=>{
   const lines=build(p);display.push([p,lines]);
   const seen=new Set(),legend=lines.filter(l=>!seen.has(l.k)&&seen.add(l.k)).map(l=>key(l.k,l.label,l.ink,l.dash)).join('');
   return '<div class="graph"><div class="graphhead"><h2>'+titles[p]+'</h2><div class="legend">'+legend+'</div></div><div class="plot" tabindex="0" aria-label="Inspect time series with the left and right keys" id="plot-'+p+'"></div></div>';
 }).join('');
 for(const [p,lines] of display){if(lines.length)plot(p,lines);else $('plot-'+p).innerHTML='<p class="empty">No readings in this window. Change the time or the lines shown.</p>'}
 $('chartNote').innerHTML=S.data==='live'?'US AQI uses hourly PM₂.₅. China AQI is the official city index. Dashed wind is measured at Beijing Capital Airport. The 100 m line is a weather analysis. <a href="#sources">Data sources</a><p>Earlier models stop at the last archived issue on 28 December. The new model starts at launch. Gaps mark hours without a saved issue or reading.</p>':'North 1.0 and Upwind were calculated retrospectively from inputs saved at each issue. Other forecasts were logged at the time. The shaded interval shows what happened after the cutoff. <a href="#accuracy">Compare errors</a>';
}
function change(){S.pins.clear();renderChart()}
function stop(){clearInterval(timer);timer=null;$('play').textContent='▶';$('play').ariaLabel='Play through hours'}
function lineOptions(){
 const check=k=>'<label><input type="checkbox" data-name="'+k+'" '+(S.selected.has(k)?'checked':'')+'>'+key(k)+'</label>';
 $('lineOptions').innerHTML=['us','cn','wind'].map(k=>'<h3>'+titles[k]+'</h3>'+types[k].map(check).join('')).join('');
 const q=$('stationSearch').value.toLowerCase();
 $('stationOptions').innerHTML=S.data==='replay'?'Station overlays are available in Recent.':Object.entries(S.places).filter(([id,p])=>(id+' '+p[0]).toLowerCase().includes(q)&&S.points.has(id)).sort(([k],[j])=>Number(S.stations.has(j))-Number(S.stations.has(k))).map(([id,p])=>'<label><input type="checkbox" data-site="'+esc(id)+'" '+(S.stations.has(id)?'checked':'')+'>'+esc(p[0])+' <small>'+esc(id)+'</small></label>').join('');
}
export function setupCharts(){
 for(const id of ['panel','horizon','dataset'])$(id).onclick=async e=>{
   const v=e.target.dataset.v;if(!v)return;stop();
   if(id==='dataset'){
     if(v==='replay'&&!S.replay)await S.loadReplay();
     S.data=v;S.cursor=null;
     if(v==='replay'){
       const ts=Object.keys(S.replay.runs).map(Number);
       for(let i=ts.length-1;i>=96;i--){
         if(ts[i]-ts[i-96]<=97){S.cursor=ts[i]-24;break}
       }
     }
   }else S[id]=v;
   change();
 };
 $('custom').onchange=()=>{$('custom').value=span();change()};
 $('cursor').oninput=e=>{stop();S.cursor=+e.target.value;change()};
 $('latest').onclick=()=>{stop();S.cursor=null;change()};
 $('play').onclick=()=>{
   if(timer)return stop();if(S.cursor>=S.end)S.cursor=Math.max(S.start,S.end-72);
   $('play').textContent='Ⅱ';$('play').ariaLabel='Pause';
   timer=setInterval(()=>{if($('forecast').hidden||S.cursor>=S.end)return stop();S.cursor++;change()},500);
 };
 for(const k of ['duration','stride'])$(k).onchange=e=>{S[k]=+e.target.value;change()};
 $('edit').onclick=()=>{lineOptions();$('lines').showModal()};
 $('stationSearch').oninput=lineOptions;
 $('lines').onchange=e=>{
   const {site,name}=e.target.dataset,set=site?S.stations:S.selected;
   if(!site&&!name)return;
   if(e.target.checked)set.add(site||name);else set.delete(site||name);change();
 };
 $('reset').onclick=()=>{stop();S.cursor=null;S.panel='both';S.horizon='24';S.selected=new Set(['net','transport','iqair','astra2','caiyun','tianqi','w10','w100']);S.stations.clear();$('duration').value=S.duration=72;$('stride').value=S.stride=3;change()};
 $('chartCsv').onclick=()=>csv('Beijing-forecasts',[['panel','series','issue_BJT','target_BJT','value','kind'],...display.flatMap(([p,lines])=>lines.flatMap(l=>l.pts.map(([t,v])=>[p,l.label,l.obs?'':iso(l.at/hour),iso(t),v,l.obs?(l.k==='analysis'?'analysis':'observed'):S.data==='replay'&&['net','transport','flat'].includes(l.k)?'replay':'forecast'])))]);
}

