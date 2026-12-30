export const $=id=>document.getElementById(id);
export const finite=Number.isFinite;
export const hour=3600000;
export const date=h=>new Date((h+8)*hour);
const pad=n=>String(n).padStart(2,'0');
export const clock=h=>pad(date(h).getUTCHours())+':'+pad(date(h).getUTCMinutes());
export const day=h=>date(h).getUTCDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][date(h).getUTCMonth()];
export const stamp=h=>finite(h)?day(h)+' '+clock(h):'—';
export const fmt=(v,n=1)=>finite(v)?String(+v.toFixed(n)):'—';
export const esc=x=>String(x??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
export async function get(url){
  const res=await fetch(url,{cache:'no-store'});if(!res.ok)throw Error('Request returned '+res.status+' for '+url);return res.json()
}
// The collector's forecast keys. A replay can contain additional, retired models.
export const forecastTypes={
 us:['net','transport','flat','cams','iqair'],cn:['tianqi','caiyun'],wind:['w10','w100']
};
const modelIds=Object.values(forecastTypes).flat();
export const defaultLines=()=>new Set(modelIds.filter(k=>k!=='flat'&&k!=='cams'));
export function collectedModels(board){
  if(!board?.latest)return new Set(modelIds);
  // Use one forecast horizon of live issues so a single provider timeout
  // doesn't remove a line. Archived runs and measurements don't count.
  const recent=Array.from({length:24},(_,i)=>board.runs[board.latest-i]?.fc);
  return new Set(modelIds.filter(k=>recent.some(fc=>fc?.[k]?.some((v,i)=>i>0&&finite(v)))));
}
export const spec={
 actual:['Measured','#18252c'],net:['Astra 3','#007e70'],transport:['Upwind','#c26416'],flat:['No change','#687c91'],
 cams:['CAMS','#b44333'],iqair:['IQAir','#246fc1'],iqairObs:['IQAir measured','#246fc1'],
 tianqi:['2345 Tianqi','#5944b2'],caiyun:['Caiyun','#a257a6'],w100:['100 m forecast','#2878c6'],w10:['10 m forecast','#d16326'],
 analysis:['100 m analysis','#152836'],ground:['Airport wind','#6b777d']
};
export const names=k=>spec[k]?.[0]??k;
export const color=k=>spec[k]?.[1]??'#6a667e';
export const key=(k,label=names(k),ink=color(k),dash=false)=>'<span class="key"><i style="color:'+ink+'" class="'+(dash?'dash':'')+'"></i>'+esc(label)+'</span>';
// Highlight a whole series from its key, or a single issue from the plot.
// Keep the focus local so a selection in one chart leaves its neighbours alone.
export function focusLines(plot,legend){
  let selected=null;
  const traces=plot.querySelectorAll('[data-series]');
  const buttons=legend.querySelectorAll('button[data-series]');
  function paint(focus){
    for(const node of traces){
      const active=focus&&node.dataset.series===focus.series&&(!focus.id||node.dataset.line===focus.id);
      node.classList.toggle('muted',!!focus&&!active);
      node.classList.toggle('focused',!!active);
    }
    for(const button of buttons){
      button.classList.toggle('muted',!!focus&&button.dataset.series!==focus.series);
      button.setAttribute('aria-pressed',String(selected?.series===button.dataset.series));
    }
  }
  function select(series,id){
    selected=!series||selected?.series===series&&(!id||selected.id===id)?null:{series,id};
    paint(selected);
  }
  for(const button of buttons){
    const series=button.dataset.series;
    button.onclick=()=>select(series);
    button.onpointerenter=()=>paint({series});
    button.onpointerleave=()=>paint(selected);
    button.onkeydown=e=>{if(e.key==='Escape')select()};
  }
  return select;
}
export function tabs(id,v){for(const b of $(id).querySelectorAll('button')){b.classList.toggle('on',b.dataset.v===String(v));b.setAttribute('aria-pressed',String(b.classList.contains('on')))}}
export const options=list=>list.map(([k,label])=>'<option value="'+esc(k)+'">'+esc(label)+'</option>').join('');
export const pair=(a,b)=>'<div class="kv"><span>'+esc(a)+'</span><b>'+esc(b)+'</b></div>';
export const path=(p,X,Y)=>p.map(([x,y],i)=>((i&&x-p[i-1][0]<=1.001)?'L':'M')+X(x).toFixed(1)+' '+Y(y).toFixed(1)).join('');
export const clamp=(n,lo,hi)=>Math.min(Math.max(n,lo),hi);
export function ticks(max){const r=max/5,n=10**Math.floor(Math.log10(Math.max(.01,r)));return n*([1,1.5,2,2.5,3,4,5,6,8,10].find(d=>d*n>=r)??10)}
export const state={data:'live',panel:'both',horizon:'24',stride:3,duration:72,selected:defaultLines(),stations:new Set(),score:'archive',period:'hourly'};

