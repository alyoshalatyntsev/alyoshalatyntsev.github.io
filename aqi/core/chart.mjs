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
  }
  return {h,city,runs};
}
