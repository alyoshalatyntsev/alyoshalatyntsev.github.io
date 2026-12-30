import {$,state as S,hour,finite,fmt,day,stamp,esc,clamp,get} from './shared.js';
import {xy} from './core/model.mjs';
import {levels,cellsAt,windsAt,compareHours,voronoi} from './core/wind.mjs';

const blue='#226ec5',orange='#d66725',green='#108762',ink='#172e42',grey='#8996a2';
const aqi=['#80d9a1','#f5e878','#f9b169','#ec7774','#b489ba','#a5556b'];
const heat=['#36865a','#a7b94c','#eb982d','#e15929','#ba2723','#730e1b'];
const ranges=(v,limits,palette)=>!finite(v)?grey:palette[limits.filter(n=>v>n).length];
const f=x=>x.toFixed(1);
const [cx,cy]=[116.4074,39.9042];
function place(id){
  const [name,lat,lon,type]=S.places[id]||[];
  return {id,name,lat,lon,type};
}
const located=p=>finite(p.lat)&&finite(p.lon);
const distance=p=>Math.hypot(...xy([null,p.lat,p.lon]));
const label=(x,y,n,anchor='middle')=>'<text x="'+f(x)+'" y="'+f(y)+'" text-anchor="'+anchor+'">'+esc(n)+'</text>';
const swatch=(color,label,square=false)=>'<span class="key"><i style="background:'+color+'" class="'+(square?'square':'')+'"></i>'+esc(label)+'</span>';
const scale=(arr,labels)=>arr.map((c,i)=>swatch(c,labels[i],true)).join('');
const size=540;

function view(radius,lat=cy,lon=cx){
  const k=size/(2*radius);
  const x=v=>size/2+(v-lon)*85.3*k,y=v=>size/2-(v-lat)*111.2*k;
  const inside=p=>located(p)&&x(p.lon)>=0&&x(p.lon)<=size&&y(p.lat)>=0&&y(p.lat)<=size;
  return {x,y,k,inside,radius};
}
const region=view(636),city=view(100,40.24,116.47),near=view(305);
function ringD(line,v){
  let d='';
  for(let i=0;i<line.length;i+=2)d+=(i?'L':'M')+f(v.x(line[i]))+' '+f(v.y(line[i+1]));
  return d+'Z';
}
// Reuse the original dashboard's DataV province and district outlines across panels.
function basemaps(){
  if($('mapDefs').firstChild)return;
  let defs='';
  for(const [id,v] of Object.entries({region,city,near})){
    const lines=S.outlines.region.map(line=>ringD(line,v));
    const land=lines.map(d=>'<path d="'+d+'"/>').join('');
    // At city scale the coarse provincial outline would double the district border.
    const districts=id==='city'?S.outlines.beijing.map(line=>'<path d="'+ringD(line,v)+'"/>').join(''):'';
    defs+='<g id="land-'+id+'" fill="#f3f2ed">'+(id==='city'?'<rect width="540" height="540"/>':land)+'</g>'+
      '<g id="lines-'+id+'" fill="none" stroke="#bdbfba" stroke-width="1.1">'+
      (id==='city'?'<g stroke="#697678" stroke-width="3.5">'+districts+'</g><g fill="#f3f2ed" stroke="none">'+districts+'</g>'+districts:
      land+'<path d="'+lines[0]+'" stroke="#5d696d" stroke-width="1.8"/>')+'</g>';
    if(id==='region')defs+='<clipPath id="windLand">'+land+'</clipPath><clipPath id="windCircle"><circle cx="270" cy="270" r="'+f(600*v.k)+'"/></clipPath>';
  }
  $('mapDefs').innerHTML=defs;
}
function frame(title,body,area='region'){
  return '<svg role="img" aria-label="'+esc(title)+'" viewBox="0 0 540 540"><use href="#land-'+area+'"/>'+body+'</svg>';
}
function rings(v){
  return [300,600].map(d=>'<circle cx="270" cy="270" r="'+f(v.k*d)+'" stroke="#88969b" stroke-dasharray="4 4" fill="none"/>'
    +label(270,270-v.k*d+5,d+' km')).join('');
}
function cities(v,points){
  const ids=v===region?[0,1,2,4,6,11,13,22,24,28,37,38]:v===near?[0,1,2,3,4,5,6,7,10,11,14]:[0];
  const occupied=points.map(p=>[v.x(p.lon),v.y(p.lat),p.r||4,p.r||4]);
  return ids.map(i=>{
    const p=place('c'+i);
    if(!v.inside(p))return '';
    const x=v.x(p.lon),y=v.y(p.lat);
    const width=p.name.length*3.75,at=clamp(x,width+5,size-width-5);
    const steps=i===2||i===3?[21,-13,33,-26]:[-13,21,-26,33];
    for(const delta of steps){
      const top=y+delta-5;
      if(top<8||top>size-8||occupied.some(([u,w,a,b])=>Math.abs(u-at)<width+a+2&&Math.abs(w-top)<8+b))continue;
      occupied.push([at,top,width,8]);return label(at,top+5,p.name);
    }
    return i===0?label(at,y-15,p.name):'';
  }).join('');
}
function marker(p,v){
  const x=v.x(p.lon),y=v.y(p.lat),r=(p.r||4)*(v===city?1.65:v===near?1.2:1);
  const shape=p.square?'<rect x="'+f(x-r)+'" y="'+f(y-r)+'" width="'+f(2*r)+'" height="'+f(2*r)+'"':
    '<circle cx="'+f(x)+'" cy="'+f(y)+'" r="'+f(r)+'"';
  return shape+' fill="'+p.ink+'" stroke="white" stroke-width=".85"><title>'+esc(p.tip)+'</title>'+(p.square?'</rect>':'</circle>');
}
function pair(id,title,legend,points,when,zoom='city'){
  const panel=(area,v,where)=>{
    const selected=points.filter(p=>v.inside(p)&&(area!=='near'||distance(p)<=300));
    let body='<use href="#lines-'+area+'"/>'+(area==='region'?rings(v):'');
    body+=selected.map(p=>marker(p,v)).join('')+cities(v,selected);
    return '<div><small>'+where+'</small>'+frame(title+' · '+where,body,area)+'</div>';
  };
  return '<div class="graph" id="'+id+'"><div class="graphhead"><h2>'+title+'</h2><small>'+when+'</small></div>'+
    '<div class="legend mapKeys">'+legend+'</div><div class="pairMaps">'+panel('region',region,'Region')+
    (zoom==='city'?panel('city',city,'Beijing municipality'):panel('near',near,'Within 300 km of Beijing'))+'</div></div>';
}

// Neighbouring hours and different wind heights often use the same sites.
// Recompute the cell edges only when the set of locations changes.
const polygons=new Map();
function mosaic(cells){
  const sites=new Map();
  for(const p of cells){
    if(!region.inside(p))continue;
    sites.set(p.lat+','+p.lon,{...p,x:region.x(p.lon),y:region.y(p.lat)});
  }
  const pts=Array.from(sites.values());
  if(!pts.length)return '';
  const key=Array.from(sites.keys()).join('|');
  let shapes=polygons.get(key);
  if(!shapes){
    shapes=voronoi(pts,size).map(poly=>poly.length<3?'':'M'+poly.map(([x,y])=>f(x)+' '+f(y)).join('L')+'Z');
    if(polygons.size>=50)polygons.delete(polygons.keys().next().value);
    polygons.set(key,shapes);
  }
  const paths=pts.map((p,i)=>{
    const col=ranges(p.aqi,[50,100,150,200,300],aqi);
    const tip=p.name+' · US AQI '+p.aqi+' · '+fmt(p.pm)+' µg/m³ · '+p.source;
    return shapes[i]?'<path class="aqiCell" data-site="'+esc(p.id)+'" data-aqi="'+p.aqi+'" data-source="'+p.source+'" data-tip="'+esc(tip)+'" d="'+shapes[i]+'" fill="'+col+'"/>':'';
  }).join('');
  return '<g clip-path="url(#windCircle)"><g clip-path="url(#windLand)">'+paths+'</g></g>';
}
function arrow(p){
  const x=region.x(p.lon),y=region.y(p.lat);
  const angle=(p.bearing??0)*Math.PI/180;
  const space=(start,delta)=>delta>0?(size-start-3)/delta:delta<0?(3-start)/delta:Infinity;
  const length=Math.max(0,Math.min(49,5+6.7*Math.sqrt(p.wind),space(x,-Math.sin(angle)),space(y,Math.cos(angle))));
  const variable=!finite(p.bearing)||p.wind<.3;
  const glyph=variable?'<circle r="4" fill="white"/>':'<path d="M0 0V'+f(length)+'m-4 -6 4 6 4 -6"/>';
  const tip=p.name+' · '+fmt(p.wind,2)+' m/s'+(variable?(p.wind<.3?' · Calm':' · Variable'):' from '+p.bearing+'°');
  return '<g data-tip="'+esc(tip)+'" class="windArrow" transform="translate('+f(x)+' '+f(y)+') rotate('+(p.bearing??0)+')" fill="none" stroke="#172e42" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">'+glyph+'</g>';
}

let timer,prior,selectedHour=0,paint;
const windLevels=()=>Array.from($('windLevels').querySelectorAll('input:checked'),el=>el.value);
function stopWind(){
  clearInterval(timer);timer=null;
  $('windPlay').textContent='▶';$('windPlay').setAttribute('aria-label','Play wind maps');
}
function rewind(){
  stopWind();selectedHour=0;$('windHour').value=0;
}
function drawWind(){
  const s=S.snapshot;
  if(!s||$('atlas').hidden)return;
  // Keep the shared hover element outside any content about to be replaced.
  $('atlas').append($('mapTip'));$('mapTip').hidden=true;
  const gap=+$('windGap').value,offsets=gap?compareHours(selectedHour,gap):[selectedHour];
  const checked=windLevels(),host=$('windPanels');
  host.classList.toggle('single',!gap);
  host.style.setProperty('--hours',offsets.length);
  host.style.setProperty('--levels',checked.length);
  $('windBack').disabled=selectedHour===-24;
  $('windNext').disabled=selectedHour===24;
  $('windStamp').textContent=stamp(s.h+selectedHour);
  $('windHour').setAttribute('aria-valuetext',stamp(s.h+selectedHour));
  const current=s.h===Math.floor(Date.now()/hour);
  $('windReset').textContent=current?'Now':'Issue hour';
  host.innerHTML=offsets.map(offset=>{
    const h=s.h+offset,cells=cellsAt(s,h),field=mosaic(cells);
    const source=offset>0?'Forecast':offset===0?(current?'Now · Measured':'Issue hour · Measured'):'Measured';
    const title=stamp(h)+' · '+(cells.length?source:'No AQI data');
    const bj=cells.find(p=>p.id==='c0');
    const cityMark='<circle cx="270" cy="270" r="9" stroke="#172e42" fill="none" stroke-dasharray="3 2" stroke-width="1.8" pointer-events="none"/>'+
      label(256,263,'Beijing'+(bj?' '+bj.aqi:''),'end');
    const layers=checked.map(level=>{
      const points=windsAt(s,h,level,S.windHistory).filter(region.inside);
      const arrows=points.map(arrow).join('');
      const note=points.length?'':level==='airport'&&offset>0?' · Observations only':' · Unavailable';
      const name=levels[level].label+note;
      const body=field+'<use href="#lines-region" pointer-events="none"/>'+arrows+cityMark;
      return '<div class="windPane" data-level="'+level+'"><small>'+name+'</small>'+
        frame(name+' · '+title+(bj?' · Beijing US AQI '+bj.aqi:''),body)+'</div>';
    }).join('');
    return '<div class="windColumn" data-offset="'+offset+'"'+(offset===selectedHour?' aria-current="time"':'')+'><div class="windDate">'+title+'</div><div class="windLayers">'+layers+'</div></div>';
  }).join('');
}
function seekWind(t){
  selectedHour=clamp(t,-24,24);
  $('windHour').value=selectedHour;
  cancelAnimationFrame(paint);
  paint=requestAnimationFrame(drawWind);
}
function initWind(){
  $('windScale').innerHTML='US AQI '+scale(aqi,['0–50','51–100','101–150','151–200','201–300','301+']);
  $('windHour').oninput=e=>{stopWind();seekWind(+e.target.value)};
  $('windGap').onchange=()=>{stopWind();seekWind(selectedHour)};
  $('windLevels').onchange=e=>{
    if(e.target.type!=='checkbox')return;
    if(!windLevels().length)e.target.checked=true;
    seekWind(selectedHour);
  };
  $('windBack').onclick=()=>{stopWind();seekWind(selectedHour-1)};
  $('windNext').onclick=()=>{stopWind();seekWind(selectedHour+1)};
  $('windReset').onclick=()=>{stopWind();seekWind(0)};
  $('windPlay').onclick=()=>{
    if(timer)return stopWind();
    if(selectedHour===24)seekWind(-24);
    $('windPlay').textContent='Ⅱ';$('windPlay').setAttribute('aria-label','Pause wind maps');
    timer=setInterval(()=>{
      if(document.hidden||$('atlas').hidden||!S.snapshot)return stopWind();
      seekWind(selectedHour+1);
      if(selectedHour===24)stopWind();
    },750);
  };
}
function windMaps(s){
  if(!prior)initWind();
  if(prior!==s){rewind();prior=s}
  drawWind();
  // Only the first three saved issues predate the full height history. Their
  // extra past analysis is separate from the immutable forecast files.
  if(!S.windHistory&&s.h>=499611&&s.h<=499613){
    get('./wind-start.json').then(early=>{
      S.windHistory=early.byTime;
      if(S.snapshot===s)drawWind();
    }).catch(()=>{ /* Keep the original issue's available levels. */ });
  }
}
function coverage(s){
  let html='';
  const t=stamp(s.obsHour),current=stamp(s.h);
  const monitors=[],rows=s.history[s.obsHour]||{};
  let unlocated=0;
  for(const [id,row] of Object.entries(rows)){
    if(!finite(row.pm))continue;
    const p=place(id);
    if(!located(p)){unlocated++;continue}
    const cityMean=p.type==='city';
    const col=cityMean?green:city.inside(p)&&p.name.startsWith('Beijing')?blue:orange;
    monitors.push({...p,ink:col,r:cityMean?4:3,square:cityMean,tip:p.name+' · '+row.pm+' µg/m³'});
  }
  html+=pair('stationMap','Air quality',swatch(blue,'Beijing stations')+swatch(orange,'Other stations')+swatch(green,'City averages',true),
    monitors,t+' · '+monitors.length+' mapped'+(unlocated?' · '+unlocated+' without coordinates':''));
  const airports=Object.entries(s.ground[s.h]||{}).map(([id,p])=>({...p,ink:blue,r:6,tip:id+' · '+fmt(p.wind)+' m/s · '+fmt(p.temp)+' °C'}));
  html+=pair('weatherMap','Weather observations',swatch(blue,'Reporting airports'),airports,current+' · '+airports.length+' reports');
  const grid=Object.entries(s.grid).map(([id,g])=>{
    const p=place(id),wind=finite(g.w100?.[0]),pm=finite(g.pm?.[0]);
    return {...p,r:4.7,ink:wind&&pm?green:wind?blue:pm?orange:grey,tip:p.name+' · '+fmt(g.w100?.[0])+' m/s · '+fmt(g.pm?.[0])+' µg/m³'};
  });
  html+=pair('modelMap','Forecast grid',swatch(green,'Weather and CAMS')+swatch(blue,'Weather only')+swatch(orange,'CAMS only'),grid,current+' · '+grid.length+' locations');
  const traffic=Object.entries(s.traffic).map(([id,p])=>{
    const q=place(id);
    return {...q,r:7,ink:ranges(p.index,[1.5,2],[green,orange,'#b52e42']),tip:q.name+' · '+fmt(p.index,2)+' · '+fmt(p.speed)+' km/h'};
  });
  html+=pair('trafficMap','Traffic congestion',swatch(green,'≤ 1.5')+swatch(orange,'1.5–2')+swatch('#b52e42','> 2'),traffic,current+' · '+traffic.length+' cities','near');
  const dots=s.fires.map(p=>({...p,r:2.9,ink:p.period==='D'?orange:p.period==='N'?blue:grey,tip:p.sat+' · '+stamp(p.ms/hour)+' · '+fmt(p.power)+' MW'}));
  const detections=[['D',orange,'Day'],['N',blue,'Night'],[undefined,grey,'Unclassified']].map(([k,col,name])=>{
    const n=dots.filter(p=>p.period===k).length;return n?swatch(col,name+' · '+n):'';
  }).join('');
  html+=pair('hotspotsMap','Satellite heat',detections,dots,'24 hours to '+stamp(s.at/hour));
  const history=s.heat;
  if(history){
    const stations=monitors.filter(p=>!p.square).map(p=>({...p,r:3,ink:distance(p)>300?green:orange}));
    const sites=history.sites.map(p=>({...p,r:4.6,ink,tip:p.lat+'° N, '+p.lon+'° E · '+p.days+' days · '+p.nights+' nights',square:true}));
    html+=pair('factoryMap','Recurring heat sources',swatch(ink,'Possible factories',true)+swatch(orange,'Stations within 300 km')+swatch(green,'More distant stations'),
      [...stations,...sites],sites.length+' sources · 7 days to '+stamp(history.h),'near');
    const temps=sites.map(p=>({...p,ink:ranges(p.temp,[30,35,40,50,60],heat),r:6,tip:p.tip+(finite(p.temp)?' · '+fmt(p.temp)+' °C':' · No reading')}));
    const seen=temps.filter(p=>finite(p.temp)).length;
    html+=pair('factoryHeatMap','Nighttime brightness temperature, °C',scale(heat,['≤ 30','30–35','35–40','40–50','50–60','> 60'])+swatch(grey,'Unseen',true),
      temps,day(history.night)+' · '+seen+' of '+sites.length+' sources detected','near');
  }else html+='<p class="note">This issue has no seven-day satellite record. Both factory maps are in the December graphics below.</p>';
  $('coverageMaps').innerHTML=html;
}
function tip(e){
  const panel=e.target.closest('.pairMaps>div,.windPane');
  const title=e.target.closest('[data-tip]')?.dataset.tip||e.target.closest('rect,circle')?.querySelector('title')?.textContent;
  const box=$('mapTip');
  if(!panel||!title){box.hidden=true;return}
  const bounds=panel.getBoundingClientRect();
  if(box.parentNode!==panel)panel.append(box);box.textContent=title;box.hidden=false;
  box.style.left=clamp(e.clientX-bounds.left-box.offsetWidth/2,0,bounds.width-box.offsetWidth)+'px';
  box.style.top=Math.max(0,e.clientY-bounds.top-box.offsetHeight-13)+'px';
}
export function renderAtlas(){
  if(!S.snapshot||!S.outlines)return;
  $('atlas').append($('mapTip'));
  $('mapTip').hidden=true;
  $('atlas').onpointerdown=tip;
  $('atlas').onpointermove=tip;
  $('atlas').onpointerleave=()=>{$('mapTip').hidden=true};
  basemaps();windMaps(S.snapshot);coverage(S.snapshot);
}
