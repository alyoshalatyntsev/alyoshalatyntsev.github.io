// Only the visible interval and AQI series belong in the first request.
// The full board owns station overlays, wind, scores and longer history.
export function chartSnapshot(board,archive={}){
  const {h}=board,city={},runs={};
  for(let t=h-72;t<=h;t++){
    const observed=board.city[t]??archive.city?.[t];
    if(observed){
      const {us,cn,iqair}=observed;
      city[t]={us,cn,iqair};
    }
    const run=board.runs[t]??archive.runs?.[t];
    if(!run)continue;
    const {at,obsHour,iqairAt,readingsAt,mode,failed}=run;
    const {net,transport,iqair,flat,cams,tianqi,caiyun}=run.fc;
    runs[t]={at,obsHour,iqairAt,readingsAt,mode,failed,fc:{net,transport,iqair,flat,cams,tianqi,caiyun}};
    if(t===h)Object.assign(runs[t],{inputs:run.inputs,count:run.count});
  }
  // The range controls can reserve the full span before older samples arrive.
  const origin=Math.min(h-1,archive.origin??h,...[board,archive].flatMap(b=>[
    ...Object.keys(b.city??{}),...Object.keys(b.runs??{})
  ]));
  return {h,origin,city,runs};
}
