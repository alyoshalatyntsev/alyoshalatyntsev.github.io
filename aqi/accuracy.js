import {$,state as S,tabs} from './shared.js?v=10';
import {performanceChart} from './timelines.js?v=14';

export function renderScores(){
  if($('accuracy').hidden)return;
  if(!S.replay)S.score='live';
  if(!S.new.latest)S.score='archive';
  for(const button of $('scoreMode').children){
    button.disabled=button.dataset.v==='live'?!S.new.latest:!S.replay;
  }
  tabs('scoreMode',S.score);
  tabs('errorPeriod',S.period);
  const averaged=S.period==='week';
  $('errorPlot').setAttribute('aria-label',(averaged?'Seven-day mean':'Hourly')+' forecast error relative to reference');
  performanceChart(S.score==='live'?S.new:S.replay,averaged);
}
export function initScores(){
  for(const [id,k] of [['scoreMode','score'],['errorPeriod','period']]){
    $(id).onclick=e=>{
      if(!e.target.dataset.v)return;
      S[k]=e.target.dataset.v;
      renderScores();
    };
  }
}
