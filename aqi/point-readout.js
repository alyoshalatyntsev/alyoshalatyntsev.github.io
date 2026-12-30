import {esc,stamp} from './shared.js?v=17';

// Keep the plot and the controls below it stationary while inspecting points.
export function pointReadout(plot){
  const strip=document.createElement('div');
  strip.className='point-readout';
  plot.append(strip);
  const item=({ink,label,value,lead})=>
    '<span class="point-value"><i style="background:'+ink+'"></i>'+
    '<span>'+esc(label)+'</span><b>'+esc(value)+'</b>'+
    (lead==null?'':'<small>+'+lead+' h</small>')+'</span>';
  let previous='';
  function show(time,rows,saved){
    const [first,...others]=rows;
    const html='<div class="point-main"><b>'+stamp(time)+'</b>'+
      (first?item(first):'No reading')+'</div><div class="point-more">'+
      (Number.isFinite(saved)?'<small>Saved '+stamp(saved)+'</small>':'')+
      others.map(item).join('')+'</div>';
    if(html===previous)return;
    strip.innerHTML=previous=html;
  }
  function clear(){
    previous='';
    strip.replaceChildren();
  }
  return {show,clear};
}
