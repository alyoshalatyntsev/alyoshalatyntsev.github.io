import {$,state as S,day,clock,stamp,finite,fmt,esc,key,color,names,path,clamp,ticks,focusLines,hour} from './shared.js?v=10';
import {drivers,failedFeeds} from './core/graphics.mjs';
import {penalties,weekly} from './core/errors.mjs?v=10';

const hidden=new Set(['cams','oldwind','astra','fable','transport','tianqi','caiyun'].map(id=>'performance-'+id));
const values=row=>Object.entries(row).filter(([,v])=>finite(v)).map(([t,v])=>[+t,v]);
const endOf=series=>Math.max(...series.map(s=>s.points.at(-1)?.[0]??-Infinity));
function legend(group,series,draw){
  const host=$(group+'Keys');
  // A replay-only selection must not leave the live chart empty.
  if(series.every(s=>hidden.has(group+'-'+s.id))&&series.length)hidden.delete(group+'-'+series[0].id);
  host.innerHTML=series.map(({id,name,ink,dash,dots})=>{
    const active=!hidden.has(group+'-'+id);
    return '<button aria-pressed="'+active+'" data-id="'+id+'" class="'+(dots?'dots':'')+'">'+key(id,name,ink,dash)+'</button>';
  }).join('');
  host.onclick=e=>{
    const button=e.target.closest('button');
    if(!button)return;
    const k=group+'-'+button.dataset.id;
    if(hidden.has(k))hidden.delete(k);else hidden.add(k);
    if(series.every(s=>hidden.has(group+'-'+s.id)))for(const s of series)hidden.delete(group+'-'+s.id);
    for(const btn of host.children)btn.setAttribute('aria-pressed',String(!hidden.has(group+'-'+btn.dataset.id)));
    draw();
  };
  draw();
}

function timeline(id,group,series,start,end,baseline,empty,short=false){
  const el=$(id),label=el.getAttribute('aria-label');
  const data=series.filter(s=>!hidden.has(group+'-'+s.id)).map(s=>({...s,points:s.points.filter(([h])=>h>=start&&h<=end)}));
  const all=data.flatMap(s=>s.points.map(p=>p[1]));
  if(!all.length){el.innerHTML='<p class="note">'+esc(empty)+'</p>';el.onclick=el.onpointermove=el.onpointerleave=el.onpointerdown=null;return}
  const max=Math.max(baseline,1,...all),step=short?Math.max(1,Math.ceil(max/3)):ticks(max);
  const w=Math.max(270,el.clientWidth),h=short?150:w<620?222:275,left=max>=1000?52:36,right=w-26,b=h-33;
  const ceiling=Math.ceil(max/step)*step;
  const X=t=>left+(right-left)*(t-start)/(end-start),Y=y=>b-(b-16)*y/ceiling;
  const text=(x,y,t,align='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+align+'">'+t+'</text>';
  let svg='<svg role="img" aria-label="'+esc(label)+'" viewBox="0 0 '+w+' '+h+'">';
  for(let i=0;i*step<=ceiling+.0001;i++){
    const v=i*step;
    svg+='<path d="M'+left+' '+Y(v)+'H'+right+'" stroke="'+(i?'#dce4e9':'#8798a4')+'" stroke-dasharray="3 3"/>';
    if(!baseline||Math.abs(Y(v)-Y(baseline))>14)svg+=text(left-7,Y(v)+4,fmt(v,2),'end');
  }
  if(baseline)svg+='<path d="M'+left+' '+Y(baseline)+'H'+right+'" stroke="#8c959b" stroke-dasharray="6 4"/>'+text(left-7,Y(baseline)+4,baseline,'end');
  const every=[1,2,3,4,6,12,24,48,72,96,120,168].find(n=>n*(right-left)/(end-start)>62)||168;
  for(let t=start;t<=end;t++)if((t+8)%every===0){
    svg+=text(X(t),b+22,(t+8)%24===0?day(t):clock(t));
  }
  const lookup=new Map();
  for(const s of data){
    const pts=s.points;
    svg+='<g data-series="'+s.id+'">';
    if(!s.dots)svg+='<path d="'+path(pts,X,Y)+'" fill="none" stroke="'+s.ink+'" stroke-width="'+(s.bold?2.7:1.75)+'" stroke-linejoin="round" stroke-dasharray="'+(s.dash?'6 4':'none')+'"/>';
    pts.forEach(([t,v],i)=>{
      if(s.dots||!pts[i+1]||t-pts[i-1]?.[0]>1||pts[i+1][0]-t>1||pts.length<10)
        svg+='<circle cx="'+X(t)+'" cy="'+Y(v)+'" r="'+(s.dots?4:2.8)+'" stroke="white" stroke-width=".7" fill="'+s.ink+'"/>';
      if(!lookup.has(t))lookup.set(t,[]);
      lookup.get(t).push([s,v]);
    });
    svg+='</g>';
  }
  el.innerHTML=svg+'<path class="cross" stroke="#718890" stroke-dasharray="3 3" /></svg><div class="hoverbox" hidden></div>';
  const box=el.lastElementChild,cross=el.querySelector('.cross');
  const select=focusLines(el,$(group+'Keys'));
  el.onclick=e=>{
    const r=el.getBoundingClientRect(),t=Math.round(start+(e.clientX-r.left-left)/(right-left)*(end-start));
    let best=9,id=e.target.closest('[data-series]')?.dataset.series;
    if(!id)for(const [line,v] of lookup.get(t)||[]){
      const d=Math.abs(Y(v)-(e.clientY-r.top));
      if(d<best){best=d;id=line.id}
    }
    select(id);
    el.onpointerleave();
  };
  el.onpointerleave=()=>{box.hidden=true;cross.removeAttribute('d')};
  el.onpointerdown=el.onpointermove=e=>{
    const x=e.clientX-el.getBoundingClientRect().left;
    const t=Math.round(start+(x-left)/(right-left)*(end-start)),rows=lookup.get(t);
    if(!rows){el.onpointerleave();return}
    const cell=([s,v])=>'<div><span style="color:'+s.ink+'">'+esc(s.name)+'</span><b>'+fmt(v,2)+'</b></div>';
    box.innerHTML='<b>'+stamp(t)+'</b>'+rows.map(cell).join('');
    cross.setAttribute('d','M'+X(t)+' 12V'+b);
    box.hidden=false;box.style.top='5px';
    box.style.left=clamp(x<w/2?x+10:x-box.offsetWidth-10,0,w-box.offsetWidth)+'px';
  };
}

const comparisons=new WeakMap();
export function performanceChart(board,averaged){
  if(!comparisons.has(board)){
    const models=['net','flat','cams','astra2','iqair','transport','tianqi','oldwind','astra','fable','caiyun'];
    const lines=models.map(id=>{
      const scores=penalties(board,id);
      return {id,name:names(id),ink:color(id),points:values(scores),week:values(weekly(scores)),bold:id==='net'};
    }).filter(s=>s.points.length);
    comparisons.set(board,lines);
  }
  const series=comparisons.get(board);
  const lines=averaged?series.filter(s=>s.week.length).map(s=>({...s,points:s.week})):series;
  const last=endOf(lines),first=Math.min(...lines.map(s=>s.points[0][0]));
  const empty=averaged?'A seven-day average needs a full week with at least 126 matched hours.':'Waiting for the first matching observation.';
  legend('performance',lines,()=>timeline('errorPlot','performance',lines,
    Math.min(last-3,Math.max(first,last-(averaged?168:120))),last,1,empty));
}

const factors=[
  ['traffic','Traffic','#078560'],['so2','Regional SO₂','#ba7810'],['pm','Regional PM₂.₅','#c43774'],
  ['w10','10 m wind','#248bad',true],['rh','Humidity','#915528',true],['pbl','Mixing height','#5944b2',true],
  ['factory','Factory heat','#1e67d1',false,true],['field','Other daytime heat','#e45f1e',false,true],['bj','Beijing PM₂.₅','#16232d']
];
const feeds=[
  ['air','Air quality','#1f74c6'],['ground','Airports','#d16326'],['grid','Forecast grid','#078560'],
  ['traffic','Traffic','#5944b2'],['heat','Satellite','#c43774'],['all','Total','#172e42']
];
function series(rows,defs,end,index){
  return defs.map(([id,name,ink,dash,dots])=>{
    const points=Object.entries(rows).filter(([t,r])=>t>end-168&&t<=end&&finite(r[id])).map(([t,r])=>[+t,r[id]]);
    if(index){
      const avg=points.reduce((s,[,v])=>s+v,0)/points.length;
      for(const p of points)p[1]=avg>0?100*p[1]/avg:0;
    }
    return {id,name,ink,dash,dots,bold:id==='bj',points};
  }).filter(s=>s.points.length);
}

export function issueCharts(){
  const s=S.snapshot,end=s.h,rows={},errors={};
  for(const source of [S.new.drivers||{},drivers(s),s.heat?.passes||{}]){
    for(const [t,row] of Object.entries(source))rows[t]={...rows[t],...row};
  }
  for(const [t,r] of Object.entries(S.new.runs)){
    if(t>end||t<=end-168)continue;
    errors[t]=r.errors??(r.failed?{all:r.failed}:failedFeeds({}));
  }
  errors[end]=failedFeeds(s.status);
  const lines=series(rows,factors,end,true),counts=series(errors,feeds,end,false).filter(s=>s.points.some(([,v])=>v>0));
  legend('factors',lines,()=>timeline('driverPlot','factors',lines,Math.min(end-3,Math.max(end-167,Math.min(...lines.map(l=>l.points[0][0])))),end,100,'No measurements for this issue.'));
  const results=Object.values(s.status),failed=results.filter(v=>!v.ok).length;
  const n=Object.keys(errors).length;
  $('failureTime').textContent=stamp(s.at/hour);
  $('failureSummary').textContent=failed+' of '+results.length+' requests failed in this run.'+
    (!counts.length&&n>1?' No failures in the last '+n+' saved runs.':'');
  $('failurePlot').hidden=$('failuresKeys').hidden=!counts.length;
  if(counts.length)legend('failures',counts,()=>timeline('failurePlot','failures',counts,Math.min(end-3,+Object.keys(errors)[0]),end,0,'No saved collection results.',true));
}
