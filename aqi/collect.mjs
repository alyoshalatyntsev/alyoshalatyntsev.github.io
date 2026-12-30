import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {collect, epoch} from './core/feeds.mjs';
import {merge, summary} from './core/archive.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, value, flag='w') => writeFileSync(file, JSON.stringify(value)+'\n', {flag});

// This directory is a disposable checkout of the data branch. The ref update
// publishes the index and its corresponding issue together, or neither.
export async function collectHour(dir, at=Date.now(), gather=collect) {
  const h = epoch(at);
  const boardFile = join(dir, 'board.json');
  const statusFile = join(dir, 'status.json');
  const previous = existsSync(boardFile) ? read(boardFile) : null;
  if (previous && (!previous.runs?.[previous.h] || previous.latest !== previous.h)) {
    throw Error('Invalid forecast index');
  }
  if (previous?.h >= h) return {h:previous.h, reused:true};
  const issue = await gather(at, fetch, previous);
  if (issue.h !== h || epoch(issue.at) !== h) throw Error('Unexpected issue hour');
  const receipt = summary(issue);
  if (issue.fc.net?.length !== 25 || !issue.fc.net.every(Number.isFinite)) {
    write(statusFile, {last:previous?.h ?? null, lastFailure:receipt});
    return {...receipt, retry:true};
  }
  const file = join(dir, 'issues', h+'.json');
  mkdirSync(join(dir, 'issues'), {recursive:true});
  write(file, issue, 'wx');
  write(boardFile, merge(previous, issue));
  write(statusFile, {last:h, lastFailure:null});
  const saved = read(file);
  const index = read(boardFile);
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
  const result = await collectHour(dir);
  console.log(JSON.stringify(result));
  if (result.retry) process.exitCode = 2;
}
