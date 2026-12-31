export const MAX_LEAD=48;

// The initial value is the measurement used at lead zero. Older issues and
// runs without enough second-day wind still contain one complete day.
export function completeForecast(net){
  return Array.isArray(net)&&(net.length===25||net.length===MAX_LEAD+1)&&net.every(Number.isFinite);
}
export const hoursIn=run=>(run?.fc?.net?.length??1)-1;

// Android 1.45 requires exactly 25 entries in board.json's fc.net. Only
// that file splits the curve. The issue, chart and model use one time series.
export function encodeBoard(board){
  const runs={};
  for(const [h,run] of Object.entries(board.runs)){
    const net=run.fc.net;
    runs[h]=net?.length===MAX_LEAD+1
      ?{...run,fc:{...run.fc,net:net.slice(0,25),netDay2:net.slice(25)}}
      :run;
  }
  return {...board,runs};
}

// Decode immediately after parsing, before validation or caching.
export function decodeBoard(board){
  for(const run of Object.values(board?.runs??{})){
    const fc=run?.fc;
    if(!fc||!Object.hasOwn(fc,'netDay2'))continue;
    if(!Array.isArray(fc.netDay2)||fc.netDay2.length!==24||!Array.isArray(fc.net)||fc.net.length!==25)
      throw Error('Invalid second day of Astra 3');
    fc.net=fc.net.concat(fc.netDay2);
    delete fc.netDay2;
  }
  return board;
}
