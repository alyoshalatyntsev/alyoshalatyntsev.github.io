// Both clients pass absolute UTC hours, including fractions of an hour.
export function timeMarkers({start,cutoff,end,left,right,top,bottom,width},now=Date.now()/3600000){
  const X=t=>left+(right-left)*(t-start)/(end-start);
  const time=t=>new Date((t+8)*3600000).toISOString().slice(11,16);
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const labels=[{id:'cutoff',name:'Cutoff',t:cutoff,color:'#23394b'}];
  if(now>=start&&now<=end)labels.push({id:'now',name:'Now',t:now,color:'#8042a0'});
  labels.sort((a,b)=>a.t-b.t);
  for(const item of labels)item.center=clamp(X(item.t),45,width-45);
  // Only move the captions when times are close. Keep the two lines exact.
  if(labels.length===2&&labels[1].center-labels[0].center<90){
    const middle=clamp((X(cutoff)+X(now))/2,91,width-91);
    labels[0].center=middle-45;
    labels[1].center=middle+45;
  }
  return labels.map(({id,name,t,color,center})=>{
    const x=X(t),dash=id==='now'?' stroke-dasharray="5 4"':'';
    const label=name+' '+time(t);
    const tip=clamp(x,center-30,center+30);
    return '<g data-marker="'+id+'" pointer-events="none">'+
      '<line x1="'+x+'" x2="'+x+'" y1="'+top+'" y2="'+bottom+'" stroke="'+color+'" stroke-width="1.6"'+dash+'/>'+
      '<line x1="'+tip+'" x2="'+x+'" y1="'+(top-8)+'" y2="'+top+'" stroke="'+color+'" stroke-width="1.4"/>'+
      '<text x="'+center+'" y="'+(top-12)+'" text-anchor="middle" style="fill:'+color+';font-size:12px;font-weight:650">'+label+'</text></g>';
  }).join('');
}

// Update only the guide layer, preserving selections, tooltips and slider positions.
export function trackTimeMarkers(){
  const frames=new WeakMap();
  let timer;
  function tick(){
    clearTimeout(timer);
    if(document.hidden)return;
    const ms=Date.now();
    for(const layer of document.querySelectorAll('g.time-markers')){
      if(frames.has(layer))layer.innerHTML=timeMarkers(frames.get(layer),ms/3600000);
    }
    timer=setTimeout(tick,60000-ms%60000+20);
  }
  document.addEventListener('visibilitychange',tick);
  tick();
  return (layer,frame)=>{
    frames.set(layer,frame);
    layer.innerHTML=timeMarkers(frame);
  };
}
