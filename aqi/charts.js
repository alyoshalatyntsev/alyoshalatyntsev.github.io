import {$,state as S,day,clock,stamp,finite,fmt,tabs,esc,key,color,names,path,clamp,ticks,hour,focusLines} from './shared.js?v=10';
import {us} from './core/model.mjs';
import {trackTimeMarkers} from './core/time-markers.mjs';
const drawTimeMarkers=trackTimeMarkers();
const types={us:['net','transport','flat','cams','astra2','iqair','astra','fable','oldwind'],cn:['tianqi','caiyun'],wind:['w10','w100']};
const titles={us:'US AQI',cn:'China AQI',wind:'Wind speed, m/s'};
const overlays=['#994862','#437576','#7259a1','#80662a','#5a809e'];
let timer;
const span=()=>S.horizon==='custom'?clamp(parseInt($('custom').value)||12,1,24):+S.horizon;
const base=()=>S.data==='live'?S.live:S.replay;
const firstHour=()=>S.cursor-S.duration;
function syncTimeline(){
 const {runs,city}=base(),hours=Object.keys(runs).map(Number);
 S.end=Math.max(...hours);
 S.start=Math.min(S.end-1,...hours,...Object.keys(city).map(Number));
 S.cursor=clamp(S.cursor??S.end,S.start+1,S.end);
 S.duration=clamp(S.duration,1,S.cursor-S.start);
 for(const [id,label,h] of [['from','startClock',firstHour()],['cursor','clock',S.cursor]]){
   const input=$(id);
   Object.assign(input,{min:S.start,max:S.end,value:h});
   input.setAttribute('aria-valuetext',stamp(h));
   $(label).textContent=stamp(h);
 }
 const pct=n=>100*n/(S.end-S.start)+'%';
 $('selection').style.left=pct(firstHour()-S.start);
 $('selection').style.right=pct(S.end-S.cursor);
}
function setCutoff(h){
 const start=firstHour();
 S.cursor=clamp(h,start+1,S.end);
 S.duration=S.cursor-start;
 redrawInterval();
}
function redrawInterval(){
 // Keep the handle under the pointer when the legend gains or loses a row.
 const rail=$('selection'),y=rail.getBoundingClientRect().top;
 change();
 if(y>0&&y<innerHeight){
   const shift=rail.getBoundingClientRect().top-y;
   if(Math.abs(shift)>1)window.scrollBy(0,shift);
 }
}
function handle(id,move){
 const input=$(id);
 input.oninput=()=>{stop();move(+input.value)};
 // On a phone the default drag threshold can span many hours. Track even
 // short swipes relative to the starting hour, retaining native key controls.
 input.ontouchstart=e=>{
   if(e.touches.length!==1)return;
   e.preventDefault();stop();
   const x=e.touches[0].clientX,origin=+input.value;
   const scale=(S.end-S.start)/input.parentElement.getBoundingClientRect().width;
   input.ontouchmove=e=>{
     if(e.touches.length!==1)return;
     const h=origin+Math.round((e.touches[0].clientX-x)*scale);
     if(h!==+input.value)move(h);
   };
 };
 input.ontouchend=input.ontouchcancel=()=>{input.ontouchmove=null};
}
function build(p){
 const {city,runs,lines}=base(),a=firstHour(),b=S.cursor+span(),all=[];
 function obs(k,fn,label=names(k),ink=color(k),dash=false){
   const pts=[];for(let t=a;t<=b;t++){let y=fn(t);if(finite(y))pts.push([t,y])}
   if(pts.length)all.push({id:k,k,label,ink,pts,obs:true,dash});
 }
 if(p==='wind'){obs('analysis',t=>city[t]?.w100);obs('ground',t=>city[t]?.ground,undefined,undefined,true)}
 else{
   obs('actual',t=>city[t]?.[p]);
   if(p==='us'&&S.selected.has('iqairObs'))obs('iqairObs',t=>city[t]?.iqair,undefined,undefined,true);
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
     all.push({id:k+'-'+t,k,label:names(k),ink:color(k),pts,issue:t,at:k==='iqair'?r.iqairAt??r.at:r.at,latest:last===Infinity,legacy:r.mode==='archive'});
     last=t;
   }
 }
 return all;
}
function plot(p,lines){
 const div=$('plot-'+p),width=Math.max(270,div.clientWidth),narrow=width<620;
 const a=firstHour(),b=S.cursor+span(),top=28,H=p==='wind'?150:p==='cn'?202:250;
 const left=narrow?32:42,right=width-(narrow?13:105),bottom=H-7;
 const X=t=>left+(right-left)*(t-a)/(b-a);
 const threshold={us:100,cn:50}[p];
 const max=lines.reduce((m,l)=>l.pts.reduce((v,q)=>Math.max(v,q[1]),m),threshold||3);
 const step=ticks(max),maxY=Math.max(step,Math.ceil(max*1.03/step)*step),Y=y=>bottom-(bottom-top)*y/maxY;
 let svg='<svg role="img" aria-label="'+titles[p]+' over time" viewBox="0 0 '+width+' '+(H+31)+'">';
 const rule=(x,y,x2,y2,stroke,dash='')=>'<path d="M'+x+' '+y+' L'+x2+' '+y2+'" stroke="'+stroke+'" stroke-dasharray="'+dash+'"/>';
 const text=(x,y,txt,anchor='start',cls='',fill='')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" class="'+cls+'" '+(fill?'style="fill:'+fill+'"':'')+'>'+esc(txt)+'</text>';
 svg+='<rect x="'+X(S.cursor)+'" y="'+top+'" width="'+(right-X(S.cursor))+'" height="'+(bottom-top)+'" fill="#f3f8fa"/>';
 for(let v=0;v<=maxY+.0001;v+=step){
   svg+=rule(left,Y(v),right,Y(v),v?'#d9e0e5':'#82909a',v?'3 3':'')+text(left-7,Y(v)+4,fmt(v,2),'end');
 }
 const minStep=(narrow?60:76)*(b-a)/(right-left);
 const interval=[1,2,3,4,6,8,12,24].find(i=>i>=minStep)??24*Math.ceil(minStep/24);
 for(let t=a;t<=b;t++){
   if((t+8)%interval!==0)continue;
   const isDay=(t+8)%24===0;
   svg+=rule(X(t),bottom,X(t),bottom+5,'#8e9ba4')+text(clamp(X(t),left,right-12),bottom+22,isDay?day(t):clock(t),'middle',isDay?'label':'');
 }
 if(threshold){
   svg+=rule(left,Y(threshold),right,Y(threshold),'#c94752','5 3')+text(left+4,Y(threshold)-5,(narrow?'':p==='us'?'US ':'China ')+'AQI '+threshold,'start','guide label','#bb374a');
 }
 svg+='<g class="time-markers"></g>';
 const labels=[];
 const order=l=>l.obs?3:l.latest?(l.k==='net'?2:1):0;
 const ordered=[...lines].sort((a,b)=>order(a)-order(b));
 for(const l of ordered){
   const prominent=l.obs||l.latest;
   const opacity=l.obs?1:l.latest?.98:.56;
   const sw=l.obs?(l.dash?1.8:2.8):l.latest?2.45:1.55;
   let d=path(l.pts,X,Y),stroke=l.ink;
   if(!l.obs&&!l.latest){
    const id='grad-'+p+'-'+l.id;
    svg+='<defs><linearGradient id="'+id+'" gradientUnits="userSpaceOnUse" x1="'+X(l.issue)+'" x2="'+X(l.pts.at(-1)[0])+'"><stop stop-color="'+l.ink+'"/><stop offset="1" stop-color="'+l.ink+'" stop-opacity=".24"/></linearGradient></defs>';
    stroke='url(#'+id+')';
   }
   svg+='<g data-series="'+l.k+'" data-line="'+l.id+'" opacity="'+opacity+'" style="--line:'+l.ink+'"><path stroke="'+stroke+'" stroke-width="'+sw+'" fill="none" stroke-linejoin="round" stroke-linecap="round" d="'+d+'" '+(l.dash?'stroke-dasharray="5 3"':'')+'/>';
   const [u,v]=l.pts[0],end=l.pts.at(-1);
   if(!l.obs||l.pts.length===1)svg+='<circle cx="'+X(u)+'" cy="'+Y(v)+'" r="'+(prominent?3.3:2.1)+'" fill="'+l.ink+'" stroke="#fff" stroke-width=".8"/>';
   for(let i=1;i<l.pts.length;i++)if(l.pts[i][0]-l.pts[i-1][0]>1)svg+='<circle cx="'+X(l.pts[i][0])+'" cy="'+Y(l.pts[i][1])+'" r="2" fill="'+l.ink+'"/>';
   if(l.obs||l.latest)svg+='<circle cx="'+X(end[0])+'" cy="'+Y(end[1])+'" r="3" fill="'+l.ink+'" stroke="white"/>';
   if(!narrow&&l.latest&&end[0]>=b-1&&!l.legacy)labels.push({l,y:Y(end[1]),name:l.k==='w100'?'100 m':l.k==='w10'?'10 m':l.label,ink:l.ink});
   svg+='</g>';
 }
 labels.sort((a,b)=>a.y-b.y);let prev=top-18;
 labels.forEach((v,i)=>{const y=Math.min(bottom+2-16*(labels.length-i-1),Math.max(v.y,prev+16));prev=y;svg+='<g class="endLabel" data-series="'+v.l.k+'" data-line="'+v.l.id+'">'+rule(right+2,v.y,right+9,y,v.ink)+text(right+12,y+4,v.name,'start','label',v.ink)+'</g>'});
 svg+='<g class="cursor"></g></svg>';
 div.innerHTML=svg+'<div class="hoverbox" hidden></div>';
 drawTimeMarkers(div.querySelector('.time-markers'),{start:a,cutoff:S.cursor,end:b,left,right,top,bottom,width});
 const box=div.querySelector('.hoverbox'),cur=div.querySelector('.cursor');
 const select=focusLines(div,div.parentNode.querySelector('.legend'));
 let focusHour=S.cursor;
 function show(t,y){
   focusHour=t;
   const found=[];
   for(const l of lines){
     const pt=l.pts.find(pt=>pt[0]===t);
     if(pt)found.push({l,v:pt[1],dist:y==null?0:Math.abs(Y(pt[1])-y)});
   }
   found.sort((x,y)=>x.dist-y.dist);
   const closest=found[0]?.l;
   cur.innerHTML=rule(X(t),top,X(t),bottom,'#586b7d','2 3')+found.slice(0,4).map(({l,v})=>'<circle cx="'+X(t)+'" cy="'+Y(v)+'" r="4" fill="'+l.ink+'" stroke="white" stroke-width="1.5"/>').join('');
   box.innerHTML='<b>'+stamp(t)+'</b>'+found.slice(0,5).map(({l,v})=>'<div><span style="color:'+l.ink+'">'+esc(l.label)+(l.obs?'':' · +'+(t-l.issue)+' h')+'</span><b>'+fmt(v)+'</b></div>').join('')+(closest&&!closest.obs?'<small>Saved '+stamp(closest.at/hour)+'</small>':found.length?'':'<small>No reading</small>');
   box.hidden=false;box.style.top='12px';box.style.left=clamp(X(t)+(X(t)>width*.52?-box.offsetWidth-9:10),0,width-box.offsetWidth)+'px';
 }
 function hover(e){
   const r=div.getBoundingClientRect();
   const t=Math.round(a+clamp((e.clientX-r.left-left)/(right-left),0,1)*(b-a));
   show(t,e.clientY-r.top);
 }
 div.onpointermove=div.onpointerdown=hover;
 div.onclick=e=>{
   const hit=e.target.closest('[data-line]')?.dataset;
   clear();
   if(hit)return select(hit.series,hit.line);
   const rect=div.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
   let closest,dist=e.pointerType==='touch'?16:8;
   for(const l of ordered){
     for(let i=0;i<l.pts.length;i++){
       const [t,v]=l.pts[i],next=l.pts[i+1];
       const dx=next&&next[0]-t===1?X(next[0])-X(t):0,dy=dx?Y(next[1])-Y(v):0;
       const u=x-X(t),w=y-Y(v),f=dx?clamp((u*dx+w*dy)/(dx*dx+dy*dy),0,1):0;
       const d=Math.hypot(u-dx*f,w-dy*f);
       if(d<=dist){dist=d;closest=l}
     }
   }
   select(closest?.k,closest?.id);
 };
 function clear(){box.hidden=true;cur.innerHTML=''}
 div.onpointerleave=clear;div.onblur=clear;
 div.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(clamp(focusHour+(e.key==='ArrowRight'?1:-1),a,b),null)}else if(e.key==='Escape'){clear();select()}};
}
export function renderChart(){
 if($('forecast').hidden||!base())return;
 for(const [id,v] of [['panel',S.panel],['dataset',S.data],['horizon',S.horizon]])tabs(id,v);
 $('customWrap').hidden=S.horizon!=='custom';
 syncTimeline();
 const display=[];
 const panels=S.panel==='both'?['us','cn']:[S.panel];
 if(S.data==='live')panels.push('wind');
 $('charts').innerHTML=panels.map(p=>{
   const lines=build(p);display.push([p,lines]);
   const seen=new Set(),legend=lines.filter(l=>!seen.has(l.k)&&seen.add(l.k)).map(l=>{
     return '<button data-series="'+l.k+'" aria-pressed="false">'+key(l.k,l.label,l.ink,l.dash)+'</button>';
   }).join('');
   return '<div class="graph"><div class="graphhead"><h2>'+titles[p]+'</h2><div class="legend switches">'+legend+'</div></div><div class="plot" tabindex="0" aria-label="Inspect time series with the left and right keys" id="plot-'+p+'"></div></div>';
 }).join('');
 for(const [p,lines] of display){if(lines.length)plot(p,lines);else $('plot-'+p).innerHTML='<p class="empty">No readings in this window. Change the time or the lines shown.</p>'}
 $('chartNote').textContent=S.data==='live'
   ?'Select a line or its name to highlight it. Select again to clear.'
   :'The shaded interval follows the cutoff. Astra 3 and Upwind use archived inputs.';
 if(S.data==='live'&&S.cursor===S.end&&S.selected.has('iqair')&&S.panel!=='cn'&&!S.new.runs[S.end]?.fc.iqair){
   $('chartNote').textContent+=' IQAir was unavailable for this issue.';
 }
}
function change(){renderChart()}
function stop(){clearInterval(timer);timer=null;$('play').textContent='▶';$('play').ariaLabel='Play through hours'}
function lineOptions(){
 const check=k=>'<label><input type="checkbox" data-name="'+k+'" '+(S.selected.has(k)?'checked':'')+'>'+key(k)+'</label>';
 $('lineOptions').innerHTML=['us','cn','wind'].map(k=>'<h3>'+titles[k]+'</h3>'+types[k].map(check).join('')+(k==='us'&&S.data==='live'?check('iqairObs'):'')).join('');
 stationOptions();
}
function stationOptions(){
 const q=$('stationSearch').value.toLowerCase();
 $('stationOptions').innerHTML=S.data==='replay'?'Station overlays are available in Recent.':Object.entries(S.places).filter(([id,p])=>(id+' '+p[0]).toLowerCase().includes(q)&&S.points.has(id)).sort(([k],[j])=>Number(S.stations.has(j))-Number(S.stations.has(k))).map(([id,p])=>'<label><input type="checkbox" data-site="'+esc(id)+'" '+(S.stations.has(id)?'checked':'')+'>'+esc(p[0])+' <small>'+esc(id)+'</small></label>').join('');
}
export function setupCharts(){
 S.stride=+$('stride').value;
 for(const id of ['panel','horizon','dataset'])$(id).onclick=async e=>{
   const v=e.target.dataset.v;if(!v)return;stop();
   if(id==='dataset'){
     if(v==='replay'&&!S.replay)return;
     S.data=v;S.cursor=null;
     if(v==='replay'){
       const ts=Object.keys(S.replay.runs).map(Number);
       for(let i=ts.length-1;i>=96;i--){
         if(ts[i]-ts[i-96]<=97){S.cursor=ts[i]-24;break}
       }
     }
   }else S[id]=v;
   if(!$('lines').hidden)lineOptions();
   change();
 };
 $('custom').onchange=()=>{$('custom').value=span();change()};
 handle('from',h=>{S.duration=S.cursor-clamp(h,S.start,S.cursor-1);redrawInterval()});
 handle('cursor',setCutoff);
 $('latest').onclick=()=>{stop();if(S.new?.latest)S.data='live';S.cursor=null;if(!$('lines').hidden)lineOptions();change()};
 $('play').onclick=()=>{
   if(timer)return stop();
   if(S.cursor>=S.end)setCutoff(firstHour()+1);
   $('play').textContent='Ⅱ';$('play').ariaLabel='Pause';
   timer=setInterval(()=>{if($('forecast').hidden||S.cursor>=S.end)return stop();setCutoff(S.cursor+1)},500);
 };
 $('stride').onchange=e=>{S.stride=+e.target.value;change()};
 function edit(open){
   $('lines').hidden=!open;
   $('edit').setAttribute('aria-expanded',String(open));
   if(open){lineOptions();$('closeLines').focus({preventScroll:true})}
   else $('edit').focus({preventScroll:true});
   renderChart();
 }
 $('edit').onclick=()=>edit($('lines').hidden);
 $('closeLines').onclick=()=>edit(false);
 $('chartWorkspace').addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('lines').hidden)edit(false)});
 $('stationSearch').oninput=stationOptions;
 $('lines').onchange=e=>{
   const {site,name}=e.target.dataset,set=site?S.stations:S.selected;
   if(!site&&!name)return;
   if(e.target.checked)set.add(site||name);else set.delete(site||name);change();
 };
 $('reset').onclick=()=>{stop();if(S.new?.latest)S.data='live';S.cursor=null;S.panel='both';S.horizon='24';S.selected=new Set(['net','transport','iqair','astra2','caiyun','tianqi','w10','w100']);S.stations.clear();S.duration=72;$('stride').value=S.stride=1;$('stationSearch').value='';if(!$('lines').hidden)lineOptions();change()};
}

