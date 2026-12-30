import {$,state as S,finite,fmt,stamp,esc,pair,hour,options,csv,clamp,iso} from './shared.js';
const labels={pm:'PM₂.₅',pm10:'PM₁₀',cn:'China AQI',no2:'NO₂',o3:'O₃',co:'CO',so2:'SO₂',dust:'Dust',uv:'UV index',aod:'Aerosol depth',w100:'100 m wind',dir:'100 m bearing',w10:'10 m wind',dir10:'10 m bearing',w850:'850 hPa wind',d850:'850 hPa bearing',rh:'Humidity',temp:'Temperature',rain:'Precipitation',press:'Pressure',pbl:'Mixing height',vis:'Visibility',sun:'Solar radiation',cloud:'Cloud cover',wind:'Surface wind',bearing:'Bearing',pressure:'Pressure',dew:'Dew point',index:'Congestion index',speed:'Road speed',power:'Radiative power',confidence:'Confidence'};
const units={pm:'µg/m³',pm10:'µg/m³',no2:'µg/m³',o3:'µg/m³',co:'mg/m³',so2:'µg/m³',dust:'µg/m³',w100:'m/s',dir:'°',w10:'m/s',dir10:'°',w850:'m/s',d850:'°',rh:'%',temp:'°C',rain:'mm',press:'hPa',pbl:'m',vis:'m',sun:'W/m²',cloud:'%',wind:'m/s',bearing:'°',pressure:'hPa',dew:'°C',speed:'km/h',power:'MW'};
const sets={obs:['pm','pm10','cn','no2','o3','so2','co'],grid:['w100','dir','pm','pm10','no2','o3','co','so2','dust','aod','uv','w10','dir10','w850','d850','rh','temp','rain','press','pbl','vis','sun','cloud'],ground:['wind','bearing','temp','pressure','dew'],traffic:['index','speed'],fires:['power','confidence']};
const names={ZBAA:'Beijing Capital',ZBAD:'Beijing Daxing',ZBTJ:'Tianjin',ZBSJ:'Shijiazhuang',ZBHH:'Hohhot',ZBYN:'Taiyuan',ZYTL:'Dalian',ZSQD:'Qingdao',ZSJN:'Jinan'};
const full=k=>labels[k]+(units[k]?' ('+units[k]+')':'');
const val=(row,k)=>k==='confidence'?row[k]??'—':fmt(row[k],k==='co'||k==='index'||k==='aod'?2:1);
const bearingKeys=['dir','dir10','d850','bearing'];
const palette=['#247d8a','#59ac9d','#e3b942','#da7638','#b64345','#753772'];
let rows=[],all=[],sort='name',descending=false,chosen='c0',set,kind,field,when;
const km=r=>finite(r.lat)&&finite(r.lon)?Math.hypot((r.lat-39.9042)*111.2,(r.lon-116.4074)*85.3):null;
function read(){
 const s=S.snapshot;kind=$('layer').value;field=$('variable').value;set=sets[kind];when=+$('mapHour').value;
 let points;
 if(kind==='grid')points=Object.fromEntries(Object.entries(s.grid).map(([k,a])=>[k,Object.fromEntries(Object.entries(a).map(([n,v])=>[n,v[when]]))]));
 else if(kind==='obs')points=s.history[when]||{};
 else if(kind==='ground')points=s.ground[when]||{};
 else if(kind==='traffic')points=s.traffic;
 else points=s.fires;
 all=Object.entries(points).map(([id,p])=>{
   const [label,lat,lon,type]=S.places[id]??[];
   return {id,name:label||names[id]||p.sat||id,lat:lat??p.lat,lon:lon??p.lon,type,time:p.ms??p.time??(kind==='grid'?s.h+when:when)*hour,...p};
 });
 const max={all:Infinity,close:200,bj:85}[$('area').value];
 rows=all.filter(r=>(km(r)??0)<=max);
 if(!rows.some(r=>r.id===chosen))chosen=rows.find(r=>r.id==='c0')?.id??rows[0]?.id;
}
function columns(){return ['name','id','time','lat','lon',...set]}
const title=k=>({name:'Location',id:'Code',time:'Beijing time',lat:'Latitude',lon:'Longitude'}[k]||full(k));
function table(){
 const q=$('query').value.toLowerCase(),list=rows.filter(r=>(r.name+' '+r.id).toLowerCase().includes(q));
 list.sort((a,b)=>{
   const x=a[sort],y=b[sort];if(x==null)return y==null?0:1;if(y==null)return -1;
   return (descending?-1:1)*(typeof x==='number'?x-y:x.localeCompare(y));
 });
 $('tableTitle').textContent=list.length+' '+(kind==='fires'?'detections':'locations');
 const cols=['name',field,...set.filter(k=>k!==field),'time','id'];
 $('readings').innerHTML='<thead><tr>'+cols.map(k=>'<th data-sort="'+k+'" tabindex="0">'+esc(title(k))+(sort===k?(descending?' ▾':' ▴'):'')+'</th>').join('')+'</tr></thead><tbody>'+list.map(r=>'<tr tabindex="0" data-id="'+esc(r.id)+'" class="'+(chosen===r.id?'highlight':'')+'">'+cols.map(k=>'<td>'+esc(['name','id'].includes(k)?r[k]:k==='time'?stamp(r.time/hour):val(r,k))+'</td>').join('')+'</tr>').join('')+'</tbody>';
}
function detail(){
 const r=rows.find(r=>r.id===chosen);
 if(!r){$('inspector').innerHTML='<p>No reports for the selected time and area.</p>';return}
 $('inspector').innerHTML='<h2>'+esc(r.name)+'</h2><p>'+esc(r.id)+' · '+stamp(r.time/hour)+'<br>'+(finite(r.lat)?r.lat.toFixed(3)+'° N, '+r.lon.toFixed(3)+'° E · '+Math.round(km(r))+' km':'Municipal monitor · coordinates unavailable')+'</p>'+
   set.map(k=>pair(labels[k],val(r,k)+(units[k]&&finite(r[k])?' '+units[k]:''))).join('')+
   (kind==='obs'&&S.points.has(r.id)?'<button style="margin-top:16px" id="overlay">Show on forecast chart</button>':'');
 if($('overlay'))$('overlay').onclick=()=>{S.stations.add(r.id);S.data='live';S.cursor=Math.min(when,S.new.h);S.panel='both';location.hash='forecast'};
}
function map(){
 const w=Math.max(270,$('map').clientWidth),height=Math.max(296,Math.min(w*.75,526)),bar=52;
 const bounds={all:655,close:225,bj:92}[$('area').value],scale=Math.min(w-25,height-bar-16)/2/bounds;
 const X=lon=>w/2+(lon-116.4074)*85.3*scale,Y=lat=>(height-bar)/2-(lat-39.9042)*111.2*scale;
 const values=rows.map(r=>r[field]).filter(finite).sort((a,b)=>a-b);
 const stops=field==='pm'?[9,20,35,55,125]:field==='cn'?[50,100,150,200,300]:bearingKeys.includes(field)?[60,120,180,240,300]:[1,2,3,4,5].map(i=>values[Math.floor(values.length*i/6)]??0);
 const col=v=>{if(!finite(v))return '#a6b0bd';const i=stops.findIndex(s=>v<=s);return palette[i<0?5:i]};
 const border=(arr,c,width)=>arr.map(line=>'<path d="'+line.map(([x,y],i)=>(i?'L':'M')+X(x).toFixed(1)+' '+Y(y).toFixed(1)).join('')+'" fill="none" stroke="'+c+'" stroke-width="'+width+'"/>').join('');
 let svg='<svg aria-label="Regional monitoring locations" viewBox="0 0 '+w+' '+height+'"><defs><clipPath id="window"><rect width="'+w+'" height="'+(height-bar)+'"/></clipPath></defs><g clip-path="url(#window)">';
 svg+=border(S.geo.province,'#bdc9cc',.85)+border(S.geo.coast,'#85afbe',1.8);
 for(const d of bounds>400?[200,400,600]:bounds>100?[100,200]:[40,80]){
  svg+='<circle style="pointer-events:none" cx="'+X(116.4074)+'" cy="'+Y(39.9042)+'" r="'+(d*scale)+'" stroke="#a1b2b9" stroke-dasharray="4 4" fill="none"/>';
  if(d!==200||bounds<=400)svg+='<text x="'+(w/2+5)+'" y="'+(Y(39.9042)-d*scale+10)+'" class="guide">'+d+' km</text>';
 }
 const visible=rows.filter(r=>finite(r.lat)&&finite(r.lon)).sort((a,b)=>Number(a.id===chosen)-Number(b.id===chosen));
 for(const r of visible){
   const x=X(r.lon),y=Y(r.lat),selected=r.id===chosen;
   const radius=kind==='fires'?clamp(Math.sqrt(r.power||0)*.8,2,10):kind==='obs'&&r.type==='station'?3.2:kind==='obs'?5:6.5;
   const angle=kind==='grid'?(field==='w10'||field==='dir10'?r.dir10:field==='w850'||field==='d850'?r.d850:r.dir):kind==='ground'?r.bearing:null;
   if(finite(angle))svg+='<path d="M0 -10V12m-4-5 4 5 4-5" transform="translate('+x+' '+y+') rotate('+angle+')" stroke="#294a60" stroke-width="1.5" fill="none"/>';
   svg+='<circle data-id="'+esc(r.id)+'" cx="'+x+'" cy="'+y+'" r="'+(selected?radius+2:radius)+'" fill="'+col(r[field])+'" stroke="'+(selected?'#172e42':'white')+'" stroke-width="'+(selected?2.5:.85)+'"><title>'+esc(r.name)+' · '+esc(val(r,field))+' '+(units[field]||'')+'</title></circle>';
 }
 const labelIds=bounds>400?['c0','c1','c2','c13','c22','c24','c37','c28','c6','c11','c8']:bounds>100?['c0','c1','c2','c10','c5','c4','c11']:['c0','c3'];
 for(const id of labelIds){
   const [n,la,lo]=S.places[id],x=X(lo),y=Y(la);
   if(x<10||x>w-10||y<12||y>height-bar-10)continue;
   if(w<585&&['c11','c6','c8'].includes(id))continue;
   svg+='<text class="placename" text-anchor="middle" x="'+clamp(x+(id==='c13'?-13:id==='c6'?10:0),40,w-45)+'" y="'+(y-10)+'">'+esc(n)+'</text>';
 }
 svg+='</g><rect y="'+(height-bar)+'" width="'+w+'" height="'+bar+'" fill="#fff"/>';
 if(values.length){
   const unit=(w-22)/6;
   palette.forEach((c,i)=>{svg+='<rect x="'+(11+unit*i)+'" y="'+(height-40)+'" width="'+(unit+.2)+'" height="9" fill="'+c+'"/>';if(i<5)svg+='<text text-anchor="middle" x="'+(11+unit*(i+1))+'" y="'+(height-13)+'">'+fmt(stops[i],2)+'</text>'});
 }else svg+='<text x="12" y="'+(height-15)+'">No numeric values</text>';
 $('map').innerHTML=svg+'</svg>';
}
export function renderMap(rebuild=false){
 if(!S.snapshot||$('network').hidden)return;
 const s=S.snapshot;
 if(rebuild){
   const k=$('layer').value;
   $('variable').innerHTML=options(sets[k].map(k=>[k,full(k)]));
   const times=k==='obs'?Object.keys(s.history).reverse():k==='ground'?Object.keys(s.ground).reverse():Array.from({length:25},(_,i)=>i);
   $('mapHour').innerHTML=options(times.map(t=>[t,k==='grid'?'+'+t+' h · '+stamp(s.h+t):stamp(+t)]));
   $('mapHourLabel').hidden=['traffic','fires'].includes(k);
   if(k==='obs'&&s.obsHour!=null)$('mapHour').value=s.obsHour;
   sort='name';descending=false;chosen='c0';$('query').value='';
 }
 read();
 $('networkNote').textContent='Issue of '+stamp(s.at/hour)+' · '+(kind==='grid'?'Model forecasts for '+stamp(s.h+when)+'. Wind vectors point downwind.':kind==='fires'?'VIIRS over the last 24 hours. Circle size indicates radiative power.':kind==='obs'?'City means and individual monitors. The table also includes sites without coordinates.':kind==='traffic'?'Congestion and road speeds at the reporting time.':'Measured airport winds. Vectors point downwind.');
 map();detail();table();
}
export function initMap(){
 $('layer').onchange=()=>renderMap(true);
 for(const id of ['variable','area','mapHour'])$(id).onchange=()=>renderMap();
 $('query').oninput=table;
 for(const elem of [$('map'),$('readings')]){
  elem.onclick=e=>{
    const row=e.target.closest('[data-id]'),th=e.target.closest('[data-sort]');
    if(row){chosen=row.dataset.id;map();detail();table();if(elem===$('readings'))$('inspector').scrollIntoView({block:'nearest'})}
    if(th){descending=th.dataset.sort===sort?!descending:true;sort=th.dataset.sort;table()}
  };
  elem.onkeydown=e=>{if(e.key==='Enter')e.target.click()};
 }
 $('pointsCsv').onclick=()=>csv('Beijing-'+kind,[columns().map(title),...rows.map(r=>columns().map(k=>k==='time'?iso(r.time/hour):r[k]))]);
}

