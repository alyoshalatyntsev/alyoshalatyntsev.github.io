import {$,state as S,tabs,errorDefaults} from './shared.js?v=30';
import {performanceChart} from './timelines.js?v=30';

export function renderScores(board,range){
  $('accuracy').hidden=false;
  for(const id of Object.keys(errorDefaults))tabs(id,S[id]);
  const averaged=S.errorPeriod==='week',log=S.errorScale==='log';
  const period=averaged?'Seven-day rolling average':'Hourly';
  $('errorPlot').setAttribute('aria-label',period+' error for '+S.errorLead+'-hour forecasts relative to reference, '+(log?'logarithmic':'linear')+' scale');
  performanceChart(board,range,{lead:+S.errorLead,averaged,log});
}
