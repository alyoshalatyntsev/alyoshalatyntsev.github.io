// The reference curve, index conversion and lead bands from the old score.py.
const breaks=[[0,9,0,50],[9.1,35.4,51,100],[35.5,55.4,101,150],[55.5,125.4,151,200],[125.5,225.4,201,300],[225.5,325.4,301,500]];
const china=[[0,35,0,50],[35,60,50,100],[60,115,100,150],[115,150,150,200],[150,250,200,300],[250,350,300,400],[350,500,400,500]];
const reference=[4.2,7.7,10.6,16.4,22.4],leads=[1,2,3,6,12];
const mean=values=>values.reduce((sum,v)=>sum+v,0)/values.length;
const valid=Number.isFinite;
function concentration(value,index){
  const n=Math.max(0,Math.min(value,500));
  const [a,b,x,y]=(index==='cn'?china:breaks).find(row=>n<=row[3]);
  return a+(b-a)*(n-x)/(y-x);
}
export function scale(lead){
  const i=leads.findIndex(t=>t>=lead);
  if(i<1)return reference[0];
  return reference[i-1]+(reference[i]-reference[i-1])*(lead-leads[i-1])/(leads[i]-leads[i-1]);
}
export function penalties({runs,city},model){
  const result={},index=['tianqi','caiyun'].includes(model)?'cn':'us';
  for(const [t,row] of Object.entries(city)){
    if(!valid(row[index]))continue;
    const observed=concentration(row[index],index);
    const bands=[[],[]];
    for(let i=1;i<=12;i++){
      const forecast=runs[t-i]?.fc[model]?.[i];
      if(valid(forecast))bands[+(i>6)].push(((concentration(forecast,index)-observed)/scale(i))**2);
    }
    const scores=bands.filter(b=>b.length).map(mean);
    if(scores.length)result[t]=mean(scores);
  }
  return result;
}

// Integrate over 168 hours by trapezoids. Bridge internal gaps only and
// require observations for at least 75% of each week, before interpolation.
export function weekly(scores){
  const points=Object.keys(scores).map(Number);
  if(!points.length)return {};
  const filled={...scores},out={};
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    for(let j=a+1;j<b;j++)filled[j]=scores[a]+(scores[b]-scores[a])*(j-a)/(b-a);
  }
  let n=0,total=0;
  for(let t=points[0]+1;t<=points.at(-1);t++){
    if(valid(scores[t]))n++;
    total+=(filled[t-1]+filled[t])/2;
    if(t-points[0]>168){
      if(valid(scores[t-168]))n--;
      total-=(filled[t-169]+filled[t-168])/2;
    }
    if(t-points[0]>=168&&n>=126)out[t]=Math.max(0,total);
  }
  return out;
}
