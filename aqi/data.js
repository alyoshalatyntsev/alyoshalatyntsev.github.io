// Only public, read-only endpoints are used here. Concurrent updates to the
// data branch can reach different CDN locations a few minutes apart.
const repo = 'alyoshalatyntsev/alyoshalatyntsev.github.io';
const raw = 'https://raw.githubusercontent.com/'+repo+'/aqi-data/';
const api = 'https://api.github.com/repos/'+repo+'/contents/';

async function read(path, valid, version='') {
  const endpoints = [
    [raw+path+(version?'?v='+version:''), {}],
    [api+path+'?ref=aqi-data', {Accept:'application/vnd.github.raw+json'}]
  ];
  for (const [url, headers] of endpoints) {
    try {
      const response = await fetch(url, {
        headers, cache:version?'no-store':'default', credentials:'omit',
        signal:AbortSignal.timeout(12000)
      });
      if (!response.ok) continue;
      const value = await response.json();
      if (valid(value)) return value;
    } catch { /* Retry through the other GitHub host. */ }
  }
  throw Error('Could not load '+path);
}

export async function readIssue(h) {
  if (!Number.isInteger(h)) throw Error('Invalid issue hour');
  return read('issues/'+h+'.json', r=>r.h===h && r.fc.net.length===25 && r.fc.net.every(Number.isFinite));
}

export async function latest(previous) {
  // Avoid re-downloading the 45-day history on every five-minute check.
  const status = await read('status.json', v=>Number.isInteger(v.last), Math.floor(Date.now()/300000));
  if (previous?.h >= status.last) return {board:previous, status};
  const board = await read('board.json', b=>b.latest===b.h && b.h>=status.last && b.runs[b.h].fc.net.length===25, status.last);
  const issue = await readIssue(board.h);
  if (issue.at !== board.runs[board.h].at) throw Error('Inconsistent forecast index');
  return {board, status, issue};
}
