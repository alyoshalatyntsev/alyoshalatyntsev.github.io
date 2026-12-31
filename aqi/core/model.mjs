import {PLACES} from './places.mjs';
import {MAX_LEAD} from './horizon.mjs';

export const VERSION = 'Astra 3';
export const finite=Number.isFinite;
export const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
export const round=n=>finite(n)?Math.round(n*10)/10:null;
export const us=pm=>{
  if(!finite(pm)||pm<0)return null;
  const x=Math.floor(pm*10+1e-8)/10;
  for(const [a,b,u,v] of [[0,9,0,50],[9.1,35.4,51,100],[35.5,55.4,101,150],[55.5,125.4,151,200],[125.5,225.4,201,300],[225.5,325.4,301,500]])
    if(x<=b)return Math.round(u+(v-u)*(x-a)/(b-a));
  return 500;
};
const rad=Math.PI/180, [_,lat0,lon0]=PLACES.c0;
export const xy=([,lat,lon])=>[(lon-lon0)*111.2*Math.cos(lat0*rad),(lat-lat0)*111.2];
const positions=Object.fromEntries(Object.entries(PLACES).filter(([,p])=>finite(p[1])).map(([k,p])=>[k,xy(p)]));
const near=(points,x,y,n)=>points.map(p=>[p,(p.x-x)**2+(p.y-y)**2]).sort((a,b)=>a[1]-b[1]).slice(0,n);
const vec=(speed,angle)=>[speed*Math.sin(angle*rad),speed*Math.cos(angle*rad)];
// Follow each parcel backwards using the wind FROM bearing. Interpolate
// velocity components, never angles. Blend the two model levels above the ground.
function wind(field,x,y,t){
  let wx=0,wy=0,total=0;
  for(const [site,ds] of near(field,x,y,5)){
    const g=site.g, s=g.w100?.[t], d=g.dir?.[t];
    if(!finite(s)||!finite(d))continue;
    let [u,v]=vec(s,d);
    if(finite(g.w10?.[t])&&finite(g.dir10?.[t])){
      const [m,n]=vec(g.w10[t],g.dir10[t]);u=.74*u+.26*m;v=.74*v+.26*n;
    }
    const w=1/(ds+300);wx+=u*w;wy+=v*w;total+=w;
  }
  return total?[wx/total,wy/total]:null;
}
function trace(field,h){
  let x=0,y=0,travel=0,covered=0;
  for(let t=h;t>0;t--){
    const w=wind(field,x,y,t); if(!w)break;
    const [u,v]=w; x+=u*3.6;y+=v*3.6;travel+=Math.hypot(u,v)*3.6;covered++;
  }
  return {x,y,travel,coverage:covered/h};
}
function sample(sites,x,y,radius){
  const best=near(sites,x,y,7);
  if(!best.length)return {};
  let mass=0,total=0;
  for(const [p,ds] of best){
    const w=1/(ds+radius*radius);mass+=p.pm*w;total+=w;
  }
  return {pm:mass/total,distance:Math.sqrt(best[0][1]),ids:best.map(([p])=>p.id)};
}
// Explicit, hand-set sparse affine layers. Rows are [bias, {input:weight}];
// every other entry of that matrix is zero. No parameters are estimated.
export const HIDDEN={
  inflow:[0,{transport:1}],outflow:[0,{transport:-1}],
  camsUp:[0,{chem:1}],camsDown:[0,{chem:-1}],
  rising:[0,{trend:1}],falling:[0,{trend:-1}],
  front:[-.65,{north:1.05,pressure:.52,ventilation:.24}],
  mixing:[-.12,{mix:1,ventilation:.2}],
  humidStill:[-.55,{still:.85,humid:.6,south:.25}],
  shallow:[-.28,{still:.47,mix:-.54,humid:.14}],
  wet:[0,{rain:1}], haze:[0,{load:1}],
  headroom:[1,{load:-.55}],southerly:[-.14,{south:1,humid:.16}],
  bgUp:[0,{regional:1}],bgDown:[0,{regional:-1}]
};
export const SECOND={
  plume:[0,{inflow:1,camsUp:.13,front:-.21}],
  cleaner:[0,{outflow:1,camsDown:.16}],
  longRise:[0,{camsUp:.86,bgUp:.29}],longFall:[0,{camsDown:.86,bgDown:.29}],
  rise:[0,{rising:1,front:-.45,wet:-.22}],fall:[0,{falling:1}],
  flush:[0,{front:.92,mixing:.33,headroom:-.48}],
  gain:[0,{humidStill:.85,shallow:.66,southerly:.32,wet:-.7,front:-.85}],
  wash:[0,{wet:1,headroom:-.16}]
};
// Readout has one set of weights for each lead. Scale evidence by
// measurement coverage, the PM available for removal, and forecast horizon.
export function readout(h,load,confidence){
  const early=1-Math.exp(-h/3.2),late=1-Math.exp(-h/10);
  const a=early*(.74-.25*late)*confidence, b=.32*late+.14*early*(1-confidence);
  const trend=h*Math.exp(-h/3.6)*.72;
  return {plume:a*.92,cleaner:-a*1.12,longRise:b*.84,longFall:-b,
    rise:trend*.92,fall:-trend,flush:-.38*early*load,gain:.285*late,wash:-.48*early*load};
}
export function layer(weights,x){
  return Object.fromEntries(Object.entries(weights).map(([name,[bias,row]])=>
    [name,Math.max(0,bias+dot(row,x))]));
}
const dot=(w,x)=>Object.entries(w).reduce((s,[k,v])=>s+v*x[k],0);
const valid=(x,def)=>finite(x)?x:def;
// Require paired speed and direction, including the end of day two. A
// truncated weather response can still support the ordinary one-day issue.
function windHorizon(g){
  const paired=t=>finite(g.w100?.[t])&&finite(g.dir?.[t]);
  const count=(a,b)=>{
    let n=0;
    for(let i=a;i<=b;i++)if(paired(i))n++;
    return n;
  };
  if(count(0,24)<19)return 0;
  return paired(MAX_LEAD)&&count(25,MAX_LEAD)>=19?MAX_LEAD:24;
}
function network(features,weights){
  const first=layer(HIDDEN,features),second=layer(SECOND,first);
  const group=(...keys)=>keys.reduce((s,k)=>s+40*weights[k]*second[k],0);
  return {transport:group('plume','cleaner'),background:group('longRise','longFall'),
    trend:group('rise','fall'),weather:group('gain','flush','wash')};
}
// now contains only readings already available in the selected issue.
// past is keyed by UTC epoch hour. Only the previous three hours are read.
export function predict({h,now,grid,past={},age=0}){
  const start=now.c0?.pm, g=grid.c0||{};
  if(!finite(start)||age>3)return null;
  const field=[],sites=[],cities=[];
  for(const [id,[x,y]] of Object.entries(positions)){
    const pm=now[id]?.pm;
    if(finite(pm)&&pm>=0&&pm<=1000){
      const p={id,x,y,pm}; sites.push(p); if(id.startsWith('c'))cities.push(p);
    }
    if(grid[id]?.w100)field.push({id,x,y,g:grid[id]});
  }
  const lag=k=>past[h-age-k]?.c0?.pm;
  let slope=0,den=0;
  for(const [k,w] of [[1,.42],[2,.36],[3,.22]])if(finite(lag(k))){
    slope+=w*(start-lag(k))/k;den+=w;
  }
  slope=clamp(slope/(den||1),-13,11)*Math.exp(-age/2);
  const regional=sample(cities,0,0,75).pm??start;
  const net=[start],transport=[start],detail=[null];
  const horizon=windHorizon(g),conditions=[];
  if(!horizon)return null;
  let rain=0,north=0,avg=0;
  for(let t=1;t<=horizon;t++){
    const lead=t+age;
    const tr=trace(field,t),dist=Math.hypot(tr.x,tr.y);
    const air=sample(sites,tr.x,tr.y,10+.055*dist);
    const support=tr.coverage*Math.min(1,sites.length/12)*Math.exp(-Math.max(0,(air.distance??999)-35)/120)*Math.min(1,dist/19);
    // Trace the full path, but taper the influence of issue-time monitors
    // after hour 24. Upwind remains the unadjusted transport comparison.
    const base=Math.max(0,t-24),period=t-base;
    const confidence=support*Math.exp(-base/24);
    const cam0=g.pm?.[0],cam=g.pm?.[t];
    // Anchor a concentration change to the measurement before allowing the
    // raw atmospheric forecast to influence the background at longer leads.
    const delta=finite(cam)&&finite(cam0)?cam-(cam0+(start-cam0)*(1-Math.exp(-lead/17))):0;
    const w=wind(field,0,0,t);
    // Use the last day of weather, so e.g. an early shower cannot continue
    // washing particles out at hour 48 after a dry second day.
    const step={rain:Math.max(0,valid(g.rain?.[t],0)),north:w?.[1]??0,speed:w?Math.hypot(...w):3};
    conditions.push(step);
    const old=conditions.length>24?conditions.shift():null;
    rain+=step.rain-(old?.rain??0);
    north+=step.north-(old?.north??0);
    avg+=step.speed-(old?.speed??0);
    const load=clamp((start-3)/40,0,3.8);
    const pbl=valid(g.pbl?.[t],550);
    const f={
      transport:clamp((air.pm??start)-start,-Math.min(start,24+6*lead),16+3.1*lead)/40,
      chem:clamp(delta,-25-3*lead,16+2*lead)/40,trend:slope/40,
      regional:clamp(regional-start,-40,40)/40,
      north:clamp(north/(period*6),-1.6,1.6),south:clamp(-north/(period*5),-1.4,1.4),
      pressure:clamp((valid(g.press?.[t],1013)-valid(g.press?.[base],valid(g.press?.[t],1013)))/6,-1,1.4),
      ventilation:clamp((avg/period-3.5)/4,-.8,1.6),still:clamp(1-avg/period/4,0,1),
      humid:clamp((valid(g.rh?.[t],50)-50)/40,-1,1),
      mix:clamp(Math.log((pbl+150)/(valid(g.pbl?.[base],pbl)+150))/1.8,-1,1),
      rain:1-Math.exp(-Math.max(0,rain)/2.5),load
    };
    const effect=network(f,readout(lead,load,confidence));
    const pm=clamp(start+Object.values(effect).reduce((a,b)=>a+b,0),1,650);
    net.push(round(pm));
    transport.push(support>0?round(start+support*(1-Math.exp(-lead/3))*((air.pm??start)-start)):null);
    detail.push({x:round(tr.x),y:round(tr.y),upwind:round(air.pm),support:confidence,sites:air.ids,
      inputs:f,effects:Object.fromEntries(Object.entries(effect).map(([k,v])=>[k,round(v)]))});
  }
  return {net,transport,detail};
}

