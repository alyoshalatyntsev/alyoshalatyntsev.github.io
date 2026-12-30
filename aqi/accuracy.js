import {$,state as S,tabs} from './shared.js?v=20';
import {performanceChart} from './timelines.js?v=22';

export function renderScores(board,range){
  $('accuracy').hidden=false;
  tabs('errorPeriod',S.period);
  const averaged=S.period==='week';
  $('errorPlot').setAttribute('aria-label',(averaged?'Seven-day mean':'Hourly')+' forecast error relative to reference');
  performanceChart(board,averaged,range);
}
