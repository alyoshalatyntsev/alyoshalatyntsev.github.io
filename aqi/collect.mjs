import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {collect, epoch, readIQAir, readLateMeasurements} from './core/feeds.mjs';
import {merge, mergeReadings, summary} from './core/archive.mjs';
import {chartSnapshot} from './core/chart.mjs';
import {completeForecast,encodeBoard,decodeBoard} from './core/horizon.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, value, flag='w') => writeFileSync(file, JSON.stringify(value)+'\n', {flag});

function saveChart(file,board){
  const earlier=new URL('./earlier.json',import.meta.url);
  const chart=chartSnapshot(board,existsSync(earlier)?read(earlier):{});
  write(file,chart);
  const check=read(file),h=board.h;
  if(check.h!==h||JSON.stringify(check.runs[h].fc.net)!==JSON.stringify(board.runs[h].fc.net)||
     check.city[h]?.us!==board.city[h]?.us)throw Error('Chart read-back failed');
}

// This directory is a disposable checkout of the data branch. The ref update
// publishes the index and its corresponding issue together, or neither.
export async function collectHour(dir, at=Date.now(), gather=collect, getIQAir=readIQAir,
    {getReadings=readLateMeasurements, automatic=false}={}) {
  const h = epoch(at);
  const boardFile = join(dir, 'board.json');
  const chartFile = join(dir, 'chart.json');
  const statusFile = join(dir, 'status.json');
  const previous = existsSync(boardFile) ? decodeBoard(read(boardFile)) : null;
  if (previous && (!previous.runs?.[previous.h] || previous.latest !== previous.h)) {
    throw Error('Invalid forecast index');
  }
  // Both automatic triggers can arrive at any minute. Allow time for the
  // hourly city register, except when recovering a gap or refreshing manually.
  if(automatic && previous?.h === h-1 && new Date(at).getUTCMinutes()<20){
    return {h,awaitingReadings:true};
  }
  if (previous?.h > h) return {h:previous.h,reused:true};
  if (previous?.h === h) {
    const run=previous.runs[h];
    // Keep issued forecasts, input timestamps and the original map immutable.
    // A failed optional source must never discard another source's update.
    const receipt={h,reused:true},updates={},missing=[];
    const save=(name,data)=>{
      const folder=join(dir,'issues'),file=join(folder,h+'-'+name+'.json');
      mkdirSync(folder,{recursive:true});
      write(file,{h,at,...data},'wx');
    };
    if(run.obsHour<h && !Number.isFinite(previous.city[h]?.pm)){
      let rows;
      try{rows=await getReadings(h)}
      catch(e){missing.push(['Beijing',e.message])}
      if(Number.isFinite(rows?.c0?.pm)){
        save('readings',{rows});
        mergeReadings(previous,{[h]:rows});
        run.readingsAt=updates.readingsAt=at;
        receipt.measurement=previous.city[h].us;
      }
    }
    if(run.failed && !run.fc.iqair){
      let result;
      try{result=await getIQAir(h)}
      catch(e){missing.push(['IQAir',e.message])}
      if(result){
        const {values,sourceHour,observed,site}=result;
        save('iqair',{sourceHour,observed,site,values});
        run.fc.iqair=values;
        run.iqairAt=updates.iqairAt=at;
        if(Number.isFinite(observed))(previous.city[sourceHour]??={}).iqair=observed;
        receipt.site=site;
        receipt.leads=values.slice(1).filter(Number.isFinite).length;
      }
    }
    if(missing.length)receipt.missing=missing;
    if(!Object.keys(updates).length){
      // Also refresh the compact format on deployment without reissuing.
      if(!existsSync(chartFile)||!Number.isInteger(read(chartFile).origin))saveChart(chartFile,previous);
      return receipt;
    }
    write(boardFile,encodeBoard(previous));
    saveChart(chartFile,previous);
    write(statusFile,{...read(statusFile),...updates});
    const saved=decodeBoard(read(boardFile));
    if(updates.iqairAt && JSON.stringify(saved.runs[h].fc.iqair)!==
        JSON.stringify(read(join(dir,'issues',h+'-iqair.json')).values))throw Error('IQAir comparison read-back failed');
    if(updates.readingsAt && saved.city[h].pm!==read(join(dir,'issues',h+'-readings.json')).rows.c0.pm)
      throw Error('Measurement read-back failed');
    return {...receipt,...updates,readBack:true};
  }
  const issue = await gather(at, fetch, previous);
  if (issue.h !== h || epoch(issue.at) !== h) throw Error('Unexpected issue hour');
  const receipt = summary(issue);
  if (!completeForecast(issue.fc.net)) {
    write(statusFile, {last:previous?.h ?? null, lastFailure:receipt});
    return {...receipt, retry:true};
  }
  const file = join(dir, 'issues', h+'.json');
  mkdirSync(join(dir, 'issues'), {recursive:true});
  write(file, issue, 'wx');
  const next=merge(previous,issue);
  write(boardFile,encodeBoard(next));
  saveChart(chartFile,next);
  write(statusFile, {last:h, lastFailure:null});
  const saved = read(file);
  const index = decodeBoard(read(boardFile));
  if (read(statusFile).last !== h || index.latest !== h || saved.h !== h ||
      JSON.stringify(index.runs[h].fc) !== JSON.stringify(saved.fc)) {
    throw Error('Forecast read-back failed');
  }
  return {...receipt, readBack:true};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw Error('Specify the data directory');
  const dir = resolve(process.argv[2]);
  if (!existsSync(join(dir, 'board.json'))) throw Error('The data checkout is missing');
  const automatic=['repository_dispatch','schedule'].includes(process.env.GITHUB_EVENT_NAME);
  const result = await collectHour(dir,Date.now(),collect,readIQAir,{automatic});
  console.log(JSON.stringify(result));
  if (result.retry) process.exitCode = 2;
}
