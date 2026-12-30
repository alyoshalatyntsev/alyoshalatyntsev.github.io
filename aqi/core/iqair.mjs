import {execFile} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';

// The public hourly table is rendered by the page. Use the runner's stock
// Chrome in a fresh profile, without the checkout's credentials or cookies.
export async function iqairPage(){
  const chrome=process.platform==='darwin'
    ?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'google-chrome';
  const profile=await mkdtemp(join(tmpdir(),'aqi-chrome-'));
  try{
    const {stdout}=await promisify(execFile)(chrome,[
      '--headless=new','--user-data-dir='+profile,'--disable-background-networking',
      '--no-first-run','--no-default-browser-check','--lang=en-US','--dump-dom','--timeout=20000',
      'https://www.iqair.com/air-quality/china/beijing/beijing'
    ],{timeout:35000,maxBuffer:6000000,env:{PATH:process.env.PATH,HOME:profile,LANG:'en_US.UTF-8'}});
    return stdout;
  }catch(e){
    throw Error(e.code==='ENOENT'?'Chrome unavailable':e.killed?'Page timeout':'Could not load forecast page');
  }finally{
    await rm(profile,{recursive:true,force:true,maxRetries:3});
  }
}
