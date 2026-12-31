import {day,clock,clamp} from './shared.js?v=29';
import {trackTimeMarkers} from './core/time-markers.mjs';

export function errorLogAxis(values,top,bottom){
  // Bound the visible scores and the reference at 1 by the nearest grid lines.
  const min=Math.min(1,...values.filter(v=>v>0)),max=Math.max(1,...values);
  const high=Math.ceil(Math.log10(max)),low=Math.min(high-1,Math.floor(Math.log10(min)));
  const grid=[],steps=high-low<=3?[1,2,5]:[1];
  for(let i=low;i<high;i++)for(const step of steps)grid.push(step*10**i);
  grid.push(10**high);
  while(grid.length>3&&grid[1]<=min)grid.shift();
  while(grid.length>3&&grid.at(-2)>=max)grid.pop();
  // Show exact zeros in a separate row below the logarithmic range.
  const lower=Math.log10(grid[0]),upper=Math.log10(grid.at(-1));
  const zero=values.includes(0),base=zero?bottom-22:bottom;
  if(zero)grid.unshift(0);
  const Y=v=>v===0?bottom:base-(base-top)*(Math.log10(v)-lower)/(upper-lower);
  return {Y,grid};
}

// Every plot controlled by the two handles uses this same Beijing time scale.
export function forecastAxis({start,cutoff,end,forecastEnd=end},width,bottom){
  const narrow=width<620,left=narrow?32:42,right=width-(narrow?13:105),top=28;
  const X=t=>left+(right-left)*(t-start)/(end-start);
  const minStep=(narrow?60:76)*(end-start)/(right-left);
  const interval=[1,2,3,4,6,8,12,24].find(i=>i>=minStep)??24*Math.ceil(minStep/24);
  const shade='<rect x="'+X(cutoff)+'" y="'+top+'" width="'+(X(forecastEnd)-X(cutoff))+'" height="'+(bottom-top)+'" fill="#f3f8fa"/>';
  let labels='<g class="time-axis">';
  for(let t=start;t<=end;t++){
    if((t+8)%interval!==0)continue;
    const isDay=(t+8)%24===0,x=X(t);
    labels+='<path d="M'+x+' '+bottom+'v5" stroke="#8e9ba4"/>'+
      '<text x="'+clamp(x,left,right-12)+'" y="'+(bottom+22)+'" text-anchor="middle" class="'+(isDay?'label':'')+'">'+(isDay?day(t):clock(t))+'</text>';
  }
  labels+='</g><g class="time-markers"></g>';
  return {left,right,top,narrow,X,shade,labels,frame:{start,cutoff,end,width,left,right,top,bottom}};
}

let drawTimeMarkers;
export function markTimes(plot,axis){
  drawTimeMarkers??=trackTimeMarkers();
  drawTimeMarkers(plot.querySelector('.time-markers'),axis.frame);
}
