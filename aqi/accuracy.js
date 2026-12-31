import {$,state as S,tabs} from './shared.js?v=29';
import {performanceChart} from './timelines.js?v=29';

export function renderScores(board,range){
  $('accuracy').hidden=false;
  tabs('errorLead',S.errorLead);
  tabs('errorScale',S.errorScale);
  const log=S.errorScale==='log';
  $('errorPlot').setAttribute('aria-label','Seven-day rolling average error for '+S.errorLead+'-hour forecasts relative to reference, '+(log?'logarithmic':'linear')+' scale');
  performanceChart(board,range,+S.errorLead,log);
}
