// 0.1.5: who speaks first in a group round. Instead of always following the order the members were picked in,
// the order is drawn at random with weights, so over time everyone gets to open the conversation about equally often.
// Whoever spoke earlier in the previous group round is less likely to go early this time (but never ruled out):
// in a previous round of k members, the member at position p (0 = first) gets weight (p+1)/(k+1);
// members who were not in that round get the full weight 1.
export function orderWeights(ids,previous=[]){
 const k=previous.length;
 return ids.map(id=>{const p=previous.indexOf(id);return p<0?1:(p+1)/(k+1)});
}
// Weighted draw without replacement: pick the first speaker by weight, then the next from those left, and so on.
// `random` returns a number in [0,1); passing a fixed function makes the order reproducible (tests use ()=>0,
// which keeps the picked order whenever no one is down-weighted).
export function speakingOrder(ids,previous=[],random=Math.random){
 const left=ids.map((id,i)=>({id,w:orderWeights(ids,previous)[i]})),out=[];
 while(left.length){
  const total=left.reduce((a,x)=>a+x.w,0);let r=Math.min(Math.max(Number(random())||0,0),0.999999999)*total,i=0;
  while(i<left.length-1&&r>=left[i].w){r-=left[i].w;i++}
  out.push(left.splice(i,1)[0].id);
 }
 return out;
}
