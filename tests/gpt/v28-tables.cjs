'use strict';
// Generate in ascending order. Ties, including all seats at one bet,
// are allowed. Each limit has its own fixed seed and duplicate filter.
function tables(L,visit,n=240000){
 const G=L===5000?500:1000, q=L===5000?1000:2000;
 const values=L===5000?[10,490,500,510,600,610,750,800,910,1000,1250,1500,2500]:
   [10,990,1000,1010,1100,1110,1250,1300,1410,1500,1800,2000,3500];
 const seen=new Set();
 function emit(kind,arr){
  if(!arr.some(x=>x%100))return;
  const a=arr.slice().sort((x,y)=>x-y),key=a.join('/');
  if(seen.has(key))return;
  seen.add(key);
  visit(a,kind,seen.size);
 }
 function grid(a,i){
  if(a.length)emit('grid',a);
  if(a.length===8)return;
  for(let t=i;t<values.length;t++){
   a.push(values[t]);grid(a,t);a.pop();
  }
 }
 grid([],0);
 for(let k=1;k<=8;k++){
  for(let diff=-110;diff<=110;diff+=10){
   const b=100*Math.floor(L/(100*k));
   const a=Array(k-1).fill(b);
   emit('boundary',[...a,L-b*(k-1)+diff]);
   if(k<=7)emit('boundary',[10,...a,L-b*(k-1)+diff]);
   emit('boundary',Array(k).fill(b+diff));
  }
 }
 for(let x=10;x<100;x+=10)for(let y=10;y<100;y+=10){
  emit('boundary',[x,L+y]);
  emit('boundary',[G+x,G+y,G+y,G+y,L-3*G]);
  emit('boundary',[q+x,...Array(L/q-1).fill(q),y]);
  emit('boundary',[G-x,G+y,G+y,L-3*G+10]);
 }
 let seed=273312+L;
 const rng=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return Math.floor(seed*n/4294967296)};
 for(let t=0;seen.size<n;t++){
  if(t>n*10)throw Error('generation failed');
  const k=2+rng(7);
  switch(t%5){
   case 0:{
    // Exactly $10 over the table limit, distributed among 2–8 bets.
    const breaks=new Set([0,L/10+1]);
    while(breaks.size<k+1)breaks.add(1+rng(L/10));
    const b=Array.from(breaks).sort((x,y)=>x-y);
    emit('over10',b.slice(1).map((x,i)=>(x-b[i])*10));break;
   }
   case 1:{
    const low=G+10*(rng(61)-10),middle=low+10*(1+rng(80));
    emit('middle',[low,...Array(2+rng(5)).fill(middle),middle+10*(1+rng(400))]);break;
   }
   case 2:{
    const common=10*(1+rng(3*G/10));
    emit('varied',Array.from({length:k},()=>rng(3)?10*(1+rng(L/20)):common));break;
   }
   case 3:{
    const x=G+100*rng(9);
    emit('tenSeat',[10,...Array.from({length:k-1},()=>rng(2)?x:(1+rng(L/100))*100)]);break;
   }
   case 4:{
    const first=10*(1+rng(2*G/10+100));
    emit('close',Array.from({length:k},()=>first+10*rng(13)));break;
   }
  }
 }
 return {L,G,values,distinct:seen.size};
}
// Same sweep as the v2.7 investigation, $10 through $10,000 over.
function* patterns(L,G,E){
 const T=L+E;
 for(let n=3;n<=8;n++){
  if(L%(n*100)===0)continue;
  const v=10*Math.floor(T/(n*10)),t=T-n*v;
  if(v<=G)continue;
  const mid=Array(n-t/10).fill(v).concat(Array(t/10).fill(v+10));
  const low=Math.floor(v/100)*100;
  for(let d=10;d<=120;d+=10){
   yield [mid[0]-d,...mid.slice(1,-1),mid[n-1]+d];
  }
  for(let k=1;k<n;k++)for(const h of [low,low+100]){
   const m=n-k,q=10*Math.floor((T-k*h)/(m*10)),r=(T-k*h-m*q)/10;
   if(r>=m||r<0||q<=G||h<=G)continue;
   const x=[...Array(k).fill(h),...Array(m-r).fill(q),...Array(r).fill(q+10)].sort((a,b)=>a-b);
   for(let d=0;d<=90;d+=10)yield [x[0]-d,...x.slice(1,-1),x.at(-1)+d];
  }
 }
}
module.exports={tables,patterns};
