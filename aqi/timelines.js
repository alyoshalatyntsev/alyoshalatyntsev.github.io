import {$,state as S,day,clock,stamp,finite,fmt,esc,key,color,names,path,clamp,ticks,focusLines,hour,forecastTypes} from './shared.js?v=30';
import {drivers,failedFeeds} from './core/graphics.mjs?v=23';
import {penalties,weekly,WEEK} from './core/errors.mjs?v=29';
import {forecastAxis,markTimes,errorLogAxis} from './forecast-axis.js?v=30';
import {pointReadout} from './point-readout.js?v=30';

const hidden=new Set(['cams','tianqi','caiyun'].map(id=>'performance-'+id));
const values=row=>Object.entries(row).filter(([,v])=>finite(v)).map(([t,v])=>[+t,v]);
function legend(group,series,draw){
  const host=$(group+'Keys');
  // A replay-only selection must not leave the live chart empty.
  if(series.every(s=>hidden.has(group+'-'+s.id))&&series.length)hidden.delete(group+'-'+series[0].id);
  host.innerHTML=series.map(({id,name,ink,dash,dots,matches})=>{
    const active=!hidden.has(group+'-'+id);
    const count=matches?'<small>'+matches+'/'+WEEK+' h</small>':'';
    return '<button aria-pressed="'+active+'" data-id="'+id+'" class="'+(dots?'dots':'')+'">'+key(id,name,ink,dash)+count+'</button>';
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

function linearAxis(max,top,bottom,short){
  const step=short?Math.max(1,Math.ceil(max/3)):ticks(max);
  const count=Math.ceil(max/step),ceiling=count*step;
  const Y=v=>bottom-(bottom-top)*v/ceiling;
  return {Y,grid:Array.from({length:count+1},(_,i)=>i*step)};
}

function timeline(id,group,series,range,baseline,empty,{short=false,log=false}={}){
  const el=$(id),label=el.getAttribute('aria-label');
  const {start,end,cutoff}=range,last=cutoff??end;
  const data=series.filter(s=>!hidden.has(group+'-'+s.id)).map(s=>({...s,points:s.points.filter(([h])=>h>=start&&h<=last)}));
  const all=data.flatMap(s=>s.points.map(p=>p[1]));
  const w=Math.max(270,el.clientWidth),h=short?150:w<620?222:275,b=h-33;
  const axis=finite(cutoff)?forecastAxis(range,w,b):null;
  let svg='<svg role="img" aria-label="'+esc(label)+'" viewBox="0 0 '+w+' '+h+'">'+(axis?.shade??'');
  if(!all.length){
    // Keep the time scale stable while dragging through gaps in coverage.
    if(axis){
      el.innerHTML=svg+axis.labels+'</svg><p class="empty"><span>'+esc(empty)+'</span></p>';
      markTimes(el,axis);
      pointReadout(el);
    }else el.innerHTML='<p class="note">'+esc(empty)+'</p>';
    el.onblur=el.onpointerleave=el.onkeydown=null;
    el.removeAttribute('tabindex');
    return;
  }
  const max=Math.max(baseline,1,...all);
  const left=axis?.left??(max>=1000?52:36),right=axis?.right??w-26,top=axis?.top??16;
  const X=axis?.X??(t=>left+(right-left)*(t-start)/(end-start));
  const {Y,grid}=log?errorLogAxis(all,top,b):linearAxis(max,top,b,short);
  const text=(x,y,t,align='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+align+'">'+t+'</text>';
  for(const v of grid){
    svg+='<path d="M'+left+' '+Y(v)+'H'+right+'" stroke="'+(v?'#dce4e9':'#8798a4')+'" stroke-dasharray="3 3"/>';
    if(!baseline||Math.abs(Y(v)-Y(baseline))>14)svg+=text(left-7,Y(v)+4,v>0&&v<.01?v.toExponential(0):fmt(v,2),'end');
  }
  if(baseline)svg+='<path d="M'+left+' '+Y(baseline)+'H'+right+'" stroke="#8c959b" stroke-dasharray="6 4"/>'+text(left-7,Y(baseline)+4,baseline,'end');
  if(axis)svg+=axis.labels;
  else{
    const every=[1,2,3,4,6,12,24,48,72,96,120,168].find(n=>n*(right-left)/(end-start)>62)||168;
    for(let t=start;t<=end;t++)if((t+8)%every===0){
      svg+=text(X(t),b+22,(t+8)%24===0?day(t):clock(t));
    }
  }
  const lookup=new Map();
  for(const s of data){
    const pts=s.points,line=log?pts.filter(([,v])=>v>0):pts;
    svg+='<g data-series="'+s.id+'">';
    if(!s.dots)svg+='<path d="'+path(line,X,Y)+'" fill="none" stroke="'+s.ink+'" stroke-width="'+(s.bold?2.7:1.75)+'" stroke-linejoin="round" stroke-dasharray="'+(s.dash?'6 4':'none')+'"/>';
    pts.forEach(([t,v],i)=>{
      const byZero=log&&(v===0||pts[i-1]?.[1]===0||pts[i+1]?.[1]===0);
      if(s.dots||byZero||!pts[i+1]||t-pts[i-1]?.[0]>1||pts[i+1][0]-t>1||pts.length<10)
        svg+='<circle cx="'+X(t)+'" cy="'+Y(v)+'" r="'+(s.dots?4:2.8)+'" stroke="white" stroke-width=".7" fill="'+s.ink+'"/>';
      if(!lookup.has(t))lookup.set(t,[]);
      lookup.get(t).push([s,v]);
    });
    svg+='</g>';
  }
  el.innerHTML=svg+'<g class="cross"></g></svg>';
  if(axis)markTimes(el,axis);
  el.tabIndex=0;
  const plot=el.firstElementChild,readout=pointReadout(el),cross=el.querySelector('.cross');
  const select=focusLines(el,$(group+'Keys'));
  plot.onclick=e=>{
    const r=el.getBoundingClientRect(),t=Math.round(start+(e.clientX-r.left-left)/(right-left)*(end-start));
    let best=9,id=e.target.closest('[data-series]')?.dataset.series;
    if(!id)for(const [line,v] of lookup.get(t)||[]){
      const d=Math.abs(Y(v)-(e.clientY-r.top));
      if(d<best){best=d;id=line.id}
    }
    select(id);
  };
  let focusHour=last;
  function clear(){readout.clear();cross.replaceChildren()}
  function show(t,y,hit){
    focusHour=t;
    const rows=[...(lookup.get(t)||[])];
    const distance=([s,v])=>s.id===hit?-1:Math.abs(Y(v)-y);
    if(y!=null)rows.sort((a,b)=>distance(a)-distance(b));
    const first=rows[0];
    cross.innerHTML='<path d="M'+X(t)+' '+top+'V'+b+'" stroke="#718890" stroke-dasharray="3 3"/>'+
      (first?'<circle cx="'+X(t)+'" cy="'+Y(first[1])+'" r="4" fill="'+first[0].ink+'" stroke="white" stroke-width="1.5"/>':'');
    readout.show(t,rows.map(([s,v])=>({ink:s.ink,label:s.name,value:(s.counts&&v>0&&v<.01?v.toPrecision(2):fmt(v,2))+
      (s.matches?' · '+s.counts[t]+'/'+WEEK+' h':'')})));
  }
  el.onpointerleave=e=>{if(e.pointerType!=='touch')clear()};
  el.onblur=clear;
  plot.onpointerdown=plot.onpointermove=e=>{
    const r=plot.getBoundingClientRect();
    const t=Math.round(start+clamp((e.clientX-r.left-left)/(right-left),0,1)*(end-start));
    show(t,e.clientY-r.top,e.target.closest('[data-series]')?.dataset.series);
  };
  el.onkeydown=e=>{
    if(['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();
      show(clamp(focusHour+(e.key==='ArrowRight'?1:-1),start,end));
    }else if(e.key==='Escape'){clear();select()}
  };
}

const comparisons=new WeakMap();
export function errorSeries(board,range,lead,averaged){
  if(!comparisons.has(board))comparisons.set(board,new Map());
  const byLead=comparisons.get(board);
  if(!byLead.has(lead)){
    const models=[...forecastTypes.us,...forecastTypes.cn];
    const lines=models.map(id=>{
      const scores=penalties(board,id,lead),counts={};
      return {id,name:names(id),ink:color(id),points:values(scores),week:values(weekly(scores,counts)),counts,bold:id==='net'};
    }).filter(s=>s.points.length);
    byLead.set(lead,lines);
  }
  const series=byLead.get(lead);
  if(!averaged)return series;
  return series.map(s=>{
    const last=s.week.findLast(([h])=>h>=range.start&&h<=range.cutoff);
    return {...s,points:s.week,matches:last&&s.counts[last[0]]};
  });
}

export function performanceChart(board,range,{lead,averaged,log}){
  const lines=errorSeries(board,range,lead,averaged);
  legend('performance',lines,()=>{
    $('weekNote').hidden=!averaged||!lines.some(s=>s.matches<WEEK&&!hidden.has('performance-'+s.id));
    timeline('errorPlot','performance',lines,range,1,'No matched '+lead+'-hour forecasts in this interval.',{log});
  });
}

const factors=[
  ['traffic','Traffic','#078560'],['so2','Regional SO₂','#ba7810'],['pm','Regional PM₂.₅','#c43774'],
  ['w10','10 m wind','#248bad',true],['rh','Humidity','#915528',true],['pbl','Mixing height','#5944b2',true],
  ['factory','Persistent nighttime heat','#1e67d1',false,true],['field','Other daytime heat','#e45f1e',false,true],['bj','Beijing PM₂.₅','#16232d']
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
  const start=Math.min(end-3,Math.max(end-167,Math.min(...lines.map(l=>l.points[0][0]))));
  legend('factors',lines,()=>timeline('driverPlot','factors',lines,{start,end},100,'No measurements for this issue.'));
  const results=Object.values(s.status),failed=results.filter(v=>!v.ok).length;
  const n=Object.keys(errors).length;
  $('failureTime').textContent=stamp(s.at/hour);
  $('failureSummary').textContent=failed+' of '+results.length+' requests failed in this run.'+
    (!counts.length&&n>1?' No failures in the last '+n+' saved runs.':'');
  $('failurePlot').hidden=$('failuresKeys').hidden=!counts.length;
  if(counts.length)legend('failures',counts,()=>timeline('failurePlot','failures',counts,{start:Math.min(end-3,+Object.keys(errors)[0]),end},0,'No saved collection results.',{short:true}));
}
