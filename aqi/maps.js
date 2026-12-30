import {$,state as S,hour,finite,fmt,day,stamp,esc,clamp} from './shared.js';
import {us,xy} from './core/model.mjs';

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

// Each monitor's patch is its Voronoi cell. Clip a square against the
// perpendicular bisectors of all other monitors, then clip to land in SVG.
function mosaic(rows){
  const sites=new Map();
  for(const [id,p] of Object.entries(rows||{})){
    const q=place(id);
    if(!finite(p.pm)||!region.inside(q))continue;
    sites.set(q.lat+','+q.lon,{x:region.x(q.lon),y:region.y(q.lat),value:us(p.pm)});
  }
  let paths='';
  for(const a of sites.values()){
    let poly=[[0,0],[size,0],[size,size],[0,size]];
    for(const b of sites.values()){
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
    const col=ranges(a.value,[50,100,150,200,300],aqi);
    if(poly.length)paths+='<path d="M'+poly.map(([x,y])=>f(x)+' '+f(y)).join('L')+'Z" fill="'+col+'" stroke="'+col+'"/>';
  }
  return '<g clip-path="url(#windCircle)" opacity=".74"><g clip-path="url(#windLand)">'+paths+'</g></g>';
}
function arrow(p){
  const x=region.x(p.lon),y=region.y(p.lat);
  const angle=(p.bearing??0)*Math.PI/180;
  const space=(start,delta)=>delta>0?(size-start-3)/delta:delta<0?(3-start)/delta:Infinity;
  const length=Math.max(0,Math.min(56,7+p.wind*4.5,space(x,-Math.sin(angle)),space(y,Math.cos(angle))));
  const variable=!finite(p.bearing)||p.wind<.3;
  const glyph=variable?'<circle r="4" fill="white"/>':'<path d="M0 0V'+f(length)+'m-4 -6 4 6 4 -6"/>';
  return '<g transform="translate('+f(x)+' '+f(y)+') rotate('+(p.bearing??0)+')" fill="none" stroke="#172e42" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><title>'+
    esc(p.name)+' · '+fmt(p.wind)+' m/s'+(variable?'':' from '+p.bearing+'°')+'</title>'+glyph+'</g>';
}
function windMaps(s){
  const panels=[[],[]];
  for(let h=s.obsHour-2;h<=s.obsHour;h++){
    const winds=s.winds?.[h]||{};
    const lower=Object.entries(s.ground[h]||{}).map(([name,p])=>({name,...p}));
    const upper=Object.entries(s.grid).map(([id,g])=>{
      const [wind,bearing]=winds[id]||(h===s.h?[g.w100?.[0],g.dir?.[0]]:[]);
      return {...place(id),wind,bearing};
    });
    const field=mosaic(s.history[h]);
    for(const [row,points] of [lower,upper].entries()){
      const title=(row?'100 m':'Airports')+' · '+stamp(h);
      const arrows=points.filter(p=>region.inside(p)&&finite(p.wind)).map(arrow);
      const note=!arrows.length?' · No wind data':'';
      const body=field+'<use href="#lines-region"/>'+arrows.join('')+
        '<circle cx="270" cy="270" r="9" stroke="#172e42" fill="none" stroke-dasharray="3 2" stroke-width="1.8"/>'+label(256,263,'Beijing','end');
      panels[row].push('<div><small>'+title+note+'</small>'+frame(title+note,body)+'</div>');
    }
  }
  $('windPanels').innerHTML=panels.flat().join('');
  $('windScale').innerHTML='US AQI '+scale(aqi,['0–50','51–100','101–150','151–200','201–300','301+']);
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
  const panel=e.target.closest('.pairMaps>div,#windPanels>div');
  const title=e.target.closest('rect,circle,g[transform]')?.querySelector('title');
  const box=$('mapTip');
  if(!panel||!title){box.hidden=true;return}
  const bounds=panel.getBoundingClientRect();
  panel.append(box);box.textContent=title.textContent;box.hidden=false;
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
