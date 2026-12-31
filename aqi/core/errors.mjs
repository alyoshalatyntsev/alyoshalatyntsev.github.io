// Reference curve and index conversions from the archived Errors chart.
const breaks=[[0,9,0,50],[9.1,35.4,51,100],[35.5,55.4,101,150],[55.5,125.4,151,200],[125.5,225.4,201,300],[225.5,325.4,301,500]];
const china=[[0,35,0,50],[35,60,50,100],[60,115,100,150],[115,150,150,200],[150,250,200,300],[250,350,300,400],[350,500,400,500]];
const reference=[4.2,7.7,10.6,16.4,22.4,26.7,28.8,29.3],leads=[1,2,3,6,12,24,36,48];
const valid=Number.isFinite;
function concentration(value,index){
  const n=Math.max(0,Math.min(value,500));
  const [a,b,x,y]=(index==='cn'?china:breaks).find(row=>n<=row[3]);
  return a+(b-a)*(n-x)/(y-x);
}
export function scale(lead){
  const i=leads.findIndex(t=>t>=lead);
  if(i<0)return reference.at(-1);
  if(i===0)return reference[0];
  return reference[i-1]+(reference[i]-reference[i-1])*(lead-leads[i-1])/(leads[i]-leads[i-1]);
}
// Index scores by the observation hour so every point uses only verified forecasts.
export function penalties({runs,city},model,lead=7){
  const result={},index=['tianqi','caiyun'].includes(model)?'cn':'us',ref=scale(lead);
  for(const [t,row] of Object.entries(city)){
    const forecast=runs[t-lead]?.fc?.[model]?.[lead];
    if(!valid(row[index])||!valid(forecast))continue;
    result[t]=((concentration(forecast,index)-concentration(row[index],index))/ref)**2;
  }
  return result;
}

// Every match has a mean, even the first one. Only matched hours produce
// points. Missing hours neither add zeros nor extend the 168-hour window.
export const WEEK=7*24;
export function weekly(scores,counts={}){
  const times=Object.keys(scores).map(Number).filter(t=>valid(scores[t])).sort((a,b)=>a-b),out={};
  let first=0,lastNonzero=-1,total=0;
  for(const [i,t] of times.entries()){
    while(times[first]<=t-WEEK)total-=scores[times[first++]];
    // A window of perfect forecasts must stay exactly zero on the log plot.
    if(first>lastNonzero)total=0;
    if(scores[t]!==0)lastNonzero=i;
    total+=scores[t];
    counts[t]=i-first+1;
    out[t]=Math.max(0,total/counts[t]);
  }
  return out;
}
