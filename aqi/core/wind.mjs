import {finite,us,clamp,VERSION} from './model.mjs?v=28';
import {MAX_LEAD} from './horizon.mjs';
import {PLACES} from './places.mjs';

// Each speed/direction pair uses a meteorological FROM bearing in degrees.
// The first two entries in the compact history predate the other levels.
export const levels={
  w10:  {label:'10 m',   dir:'dir10',offset:2},
  w100: {label:'100 m',  dir:'dir',  offset:0},
  w850: {label:'850 hPa',dir:'d850', offset:4},
  airport:{label:'Airports'}
};
function location(id){
  const [name,lat,lon]=PLACES[id]||[];
  if(finite(lat)&&finite(lon))return {id,name,lat,lon};
}

export function cellsAt(s,h){
  const lead=h-s.h,cells=[];
  if(!Number.isInteger(lead)||lead< -24||lead>MAX_LEAD)return cells;
  if(lead<=0){
    for(const [id,p] of Object.entries(s.history[h]||{})){
      const q=location(id);
      if(q&&finite(us(p.pm)))cells.push({...q,pm:p.pm,aqi:us(p.pm),source:'Measured'});
    }
    return cells;
  }
  for(const [id,g] of Object.entries(s.grid)){
    const q=location(id);
    const local=id==='c0'&&finite(s.pmfc?.[lead])&&finite(s.fc.net?.[lead]);
    const pm=local?s.pmfc[lead]:g.pm?.[lead],aqi=local?s.fc.net[lead]:us(pm);
    if(q&&finite(aqi))cells.push({...q,pm,aqi,source:local?VERSION:'CAMS'});
  }
  return cells;
}

export function mixingHeight(s,h,id='c0'){
  const lead=h-s.h;
  if(!Number.isInteger(lead)||lead< -24||lead>MAX_LEAD)return null;
  const v=lead<0?s.winds?.[h]?.[id]?.[6]??(id==='c0'?s.analysis?.[h]?.pbl:null):s.grid[id]?.pbl?.[lead];
  return finite(v)&&v>=0?v:null;
}

export function windsAt(s,h,level,earlier={}){
  const lead=h-s.h,layer=levels[level],points=[];
  if(!layer||!Number.isInteger(lead)||lead< -24||lead>MAX_LEAD)return points;
  if(level==='airport'){
    if(lead>0)return points;
    for(const [name,p] of Object.entries(s.ground[h]||{})){
      if(finite(p.wind)&&finite(p.lat)&&finite(p.lon))points.push({name,lat:p.lat,lon:p.lon,wind:p.wind,bearing:p.bearing});
    }
    return points;
  }
  const ids=lead<0?new Set([...Object.keys(earlier[h]||{}),...Object.keys(s.winds?.[h]||{})]):Object.keys(s.grid);
  for(const id of ids){
    const q=location(id);
    if(!q)continue;
    let wind,bearing;
    if(lead<0){
      const offset=layer.offset,saved=s.winds?.[h]?.[id];
      const row=saved?.length>offset?saved:earlier[h]?.[id];
      wind=row?.[offset];bearing=row?.[offset+1];
    }else{
      const g=s.grid[id];
      wind=g[level]?.[lead];bearing=g[layer.dir]?.[lead];
    }
    if(finite(wind)&&wind>=0)points.push({...q,wind,bearing:finite(bearing)?bearing:null});
  }
  return points;
}

// Drop a neighbour outside the window rather than changing the spacing.
export function compareHours(selected,gap,last=MAX_LEAD){
  const t=clamp(selected,-24,last),step=clamp(gap,1,24);
  return [t-step,t,t+step].filter(h=>h>=-24&&h<=last);
}

// Clip each site's square against the other sites' perpendicular bisectors.
// The projection is in kilometres at Beijing's latitude, with equal x/y scale.
export function voronoi(sites,size){
  return sites.map(a=>{
    let poly=[[0,0],[size,0],[size,size],[0,size]];
    for(const b of sites){
      if(a===b||!poly.length)continue;
      const dx=b.x-a.x,dy=b.y-a.y,mid=(dx*(a.x+b.x)+dy*(a.y+b.y))/2;
      const d=p=>p[0]*dx+p[1]*dy-mid;
      let p=poly.at(-1),dp=d(p);
      const next=[];
      for(const q of poly){
        const dq=d(q);
        if((dp>0)!==(dq>0)){
          const t=dp/(dp-dq);
          next.push([p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])]);
        }
        if(dq<=0)next.push(q);
        p=q;dp=dq;
      }
      poly=next;
    }
    return poly;
  });
}
