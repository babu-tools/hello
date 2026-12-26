// node tests/gpt/v28-relief.test.cjs [v2.7 calculator HTML] [5000|8000]
// node tests/gpt/v28-relief.test.cjs --matrix [v2.7 calculator HTML]
// Reproduce the previously reported tables. No packages or network required.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {calc,calcStrict,cuts,checkRelief,check,forEachTable,totals}=require('./v2-matrix.test.cjs');
const {tables,patterns}=require('./v28-tables.cjs');
const matrix=process.argv[2]==='--matrix',path=process.argv[matrix?3:2];
const html=path?fs.readFileSync(path,'utf8'):
  execFileSync('git',['show','9b884be:baccarat-cut-gpt.html'],{cwd:__dirname,encoding:'utf8'});
assert(html.includes('<span class="version">v2.7</span>'),'provide the v2.7 calculator');
const old=Function(html.slice(html.indexOf('const INPUT_UNIT'),html.indexOf('let currentBetScale'))+
  html.slice(html.indexOf('function computeSide('),html.indexOf('// ---- render result'))+';return computeSide')();
const bets=a=>a.map((amount,i)=>({amount,seat:i+1}));
const sum=a=>a.reduce((s,v)=>s+v,0);
if(matrix){
 for(const [name,n] of Object.entries(totals)){
  const stats={name,n:0,same:0,improved:0,offerOnly:0,oneChipKept:0,unchangedMethods:0};
  forEachTable(name,(a,L,G)=>{
   stats.n++;
   const seats=bets(a);
   for(const m of ['high','proportional','old','fair']){
    const prev=old(seats,L,G,m),r=calc(a,L,G,m);
    if(m==='old'||m==='fair'){
     assert.deepEqual(r,prev);
     stats.unchangedMethods++;
    }else if(prev.state!=='cut'||prev.finalEffectiveTotal===L){
     assert.deepEqual(r,prev);
     stats.same++;
    }else{
     assert.deepEqual(calcStrict(a,L,G,m),prev);
     checkRelief(a,L,G,m,r,prev);
     if(r.relief)stats.improved++;else if(r.singleChip)stats.oneChipKept++;else stats.offerOnly++;
    }
   }
  });
  assert.equal(stats.n,n);
  assert.equal(stats.same+stats.improved+stats.offerOnly+stats.oneChipKept,2*n);
  assert.equal(stats.unchangedMethods,2*n);
  console.log(JSON.stringify(stats));
 }
 process.exit(0);
}
for(const L of process.argv[3]?[Number(process.argv[3])]:[5000,8000]){
 const G=L===5000?500:1000;
 const stats={L,G};
 const hit=(k,n=1)=>stats[k]=(stats[k]||0)+n;
 const max=(k,x)=>stats[k]=Math.max(stats[k]||0,x);
 const ref=(a,m='high')=>old(bets(a),L,G,m);
 function test(a){
  hit('tables');
  if(a.includes(10))hit('tenSeat');
  const T=sum(a),E=T-L;
  let high,prop,prior;
  for(const m of ['high','proportional','old','fair']){
   const prev=ref(a,m),r=calc(a,L,G,m);
   if(prev.state!=='cut'||m==='old'||m==='fair'||prev.finalEffectiveTotal===L){
    assert.deepEqual(r,prev);
    if(m==='fair'&&high?.exchange&&prev.finalEffectiveTotal===L){
      hit('ordinaryFairExact');
      if(Math.max(...cuts(prev).map((v,i)=>v-cuts(high)[i]))>100)hit('fairMovesOver100');
    }
   }else{
    assert.deepEqual(calcStrict(a,L,G,m),prev);
    checkRelief(a,L,G,m,r,prev);
   }
   if(r.state!=='cut')continue;
   const v=check(a,L,G,r,m);
   assert(Math.abs((r.rateGap||0)-v.inv)<1e-8);
   if(m==='high'){high=r;prior=prev}
   if(m==='proportional')prop=r;
  }
  if(!high)return;
  hit('cut');
  assert.equal(high.finalEffectiveTotal,prop.finalEffectiveTotal);
  if(!high.highBetPolicy.affectedSeats.length)assert.deepEqual(high.exchange,prop.exchange);
  const H=cuts(high),P=cuts(prop);
  let cost=0;
  for(let i=0;i<a.length;i++){
   cost+=H[i]-P[i];
   if(a[i]!==a[i+1])assert(cost<=0);
   if(a[i]<=high.highBetPolicy.threshold)assert(H[i]<=P[i]);
  }
  const before=L-prior.finalEffectiveTotal,gap=L-high.finalEffectiveTotal;
  const loose=sum(a.map(v=>v>G?v%100:0));
  const unavoidable=E%100>loose?100-E%100:0;
  assert(gap>=unavoidable&&gap<=before);
  assert.equal(!!high.exchange,gap>0&&!high.singleChip);
  if(E<100){
   hit('small');
   assert(!high.exchange&&gap+E<=100);
   if(before){
    assert(high.singleChip&&prop.singleChip&&gap+E===100);
    hit('oneChip');
    hit(high.manualPlan.length?'oneChipTied':'oneChipSolo');
    if(high.relief)hit('reducedToOne');
   }else hit('smallExact');
  }else assert(!high.singleChip&&!prop.singleChip);
  if(E===10){
   hit('ten');
   if(before)hit('tenBeforeOver');
   assert.equal(gap,before?90:0);
   if(!loose)hit('noLooseTen');
   if(high.manualPlan.length)hit(gap?'tenTiedChip':'tenTiedExact');
   if(gap)hit('tenAfterOver');
   max('tenMax',gap+E);
  }
  if(!before)hit('sameExact');
  else hit('beforeOver');
  if(!gap)hit('afterExact');
  else if(!high.singleChip){
   hit('offer');
   if(gap===unavoidable)hit('chipMinimum');
   if(high.manualCutTotal>100)hit('existingMultiSeatOver100');
   if(high.exchange.manualCutTotal)hit('offerWithTies');
   max('maxAfter',gap);
  }
  if(high.relief){
   hit('improved');
   hit(gap?'partial':'fixed');
   if(!high.manualCutTotal)hit('noVolunteer');
   if(high.manualPlan.length===2)hit('twoInstructions');
   if(high.manualPlan.length>2)hit('threeOrMoreGroups');
   if(high.relief.raised===0)hit('noIncreasedSeat');
   max('maxVolunteer',high.manualCutTotal);
   max('maxRaised',high.relief.raised);
   max('maxSaved',before-gap);
  }
 }
 tables(L,a=>{try{test(a)}catch(e){console.error({L,G,a});throw e}});
 assert.equal(stats.cut,L===5000?182604:189465);
 assert.equal(stats.beforeOver,L===5000?45695:79158);
 assert.equal(stats.tenAfterOver,stats.tenBeforeOver);
 assert.equal(stats.oneChip,L===5000?3747:3045);
 assert.equal(stats.reducedToOne,L===5000?535:334);
 assert.equal(stats.afterExact+stats.oneChip+stats.offer,stats.cut);
 console.log(JSON.stringify(stats));
 // Pair each prior overshoot with a table of the same size and total
 // that needed no exception. Include the exact $1,000 example shown.
 function counterpart(a){
  for(let d=10;d<=600;d+=10)for(let i=0;i<a.length;i++)for(let j=a.length-1;j>=0;j--){
   if(i===j||a[i]-d<=G)continue;
   const b=a.slice();b[i]-=d;b[j]+=d;
   if(!b.some(v=>v%100))continue;
   b.sort((x,y)=>x-y);
   const r=ref(b);
   if(r.finalEffectiveTotal===L&&!r.manualCutTotal)return b;
  }
 }
 const needsExchange=new Map([[1200,100],[1800,190],[4200,190],[5400,100],[6000,190],[8400,190],[9600,100]]);
 for(let E=10;E<=10000;E+=10){
  const mid=(L+1000)/3;
  let a=E===1000?[mid-20,mid-10,mid+30]:null;
  if(!a)for(const x of patterns(L,G,E)){
   if(x[0]>G&&x.some(v=>v%100)&&ref(x).finalEffectiveTotal<L){a=x;break}
  }
  assert(a);
  const control=E===1000?[mid-30,mid-10,mid+40]:counterpart(a);
  assert(control&&a.length===control.length&&sum(a)===L+E&&sum(control)===L+E);
  for(const m of ['high','proportional']){
   const prev=ref(a,m),cur=calc(a,L,G,m);
   assert(prev.finalEffectiveTotal<L&&cur.relief,JSON.stringify({a,L,G,E,m}));
   const remaining=E<100?100-E:L===8000?needsExchange.get(E)||0:0;
   assert.equal(L-cur.finalEffectiveTotal,remaining);
   if(E<100)assert(cur.singleChip&&!cur.exchange&&cur.cutTotal+cur.manualCutTotal===100);
   else if(remaining)assert.equal(cur.exchange.finalEffectiveTotal,L);
   checkRelief(a,L,G,m,cur,prev);
   const ok=ref(control,m);
   assert.equal(ok.finalEffectiveTotal,L);
   assert.deepEqual(calc(control,L,G,m),ok);
  }
 }
 console.log('OK',L,'$10–$10,000 / 1,000 prior overcuts + 1,000 controls / high and proportional / exchanges:',L===8000?needsExchange.size:0);
}
