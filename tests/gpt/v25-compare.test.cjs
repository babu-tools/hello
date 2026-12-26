// Compare the actual historical releases from the local Git history.
// node tests/gpt/v25-compare.test.cjs [A B D mix target stress edge]
// --all-v16 also runs v1.6 on every eligible table with an equal-bet group.
'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {forEachTable,totals,calcStrict:calc}=require('./v2-matrix.test.cjs');
function historical(commit) {
  const src=execFileSync('git',['show',commit+':baccarat-cut-gpt.html'],{cwd:__dirname,encoding:'utf8'});
  const code=src.slice(src.indexOf('const INPUT_UNIT'),src.indexOf('let currentBetScale'))+
    src.slice(src.indexOf('function computeSide('),src.indexOf('// ---- render result'));
  return Function(code+';return computeSide')();
}
const v16=historical('68a27a1'),v24=historical('e588e5a'),v25=historical('4449b2f');
const v26=historical('4762fb7');
const args=process.argv.slice(2),full=args.includes('--all-v16'),names=args.filter(x=>x!=='--all-v16');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const base=r=>r.rows.map(row=>row.cut);
const gap=(a,c)=>{
  let worst=0;
  for(let i=0;i<a.length;i++)for(let j=0;j<i;j++){
    if(a[i]!==a[j])worst=Math.max(worst,100*(c[j]/a[j]-c[i]/a[i]));
  }
  return worst;
};
// Compare adjacent releases independently: v2.5 must still match the
// v1.6 instructions on its accepted changes, and v2.6 can only remove
// existing volunteer groups of at least three equal middle bets.
function compareMiddle(a,m,b,r,counts){
  assert.equal(r.state,b.state);
  if(m==='old'||m==='fair'||b.state!=='cut'){
    assert.deepEqual(r,b);
    return;
  }
  assert.equal(r.finalEffectiveTotal,b.finalEffectiveTotal);
  assert.equal(r.ratio,b.ratio);
  if(m==='high'){
    for(const key of ['median','reference','threshold','affectedSeats','cluster']){
      assert.deepEqual(r.highBetPolicy[key],b.highBetPolicy[key]);
    }
  }
  if(!r.equalized){
    assert.deepEqual(r.rows,b.rows);
    assert.deepEqual(r.manualPlan,b.manualPlan);
    assert.equal(r.rateGap,b.rateGap);
    return;
  }
  const removed=b.manualPlan.filter(p=>!r.manualPlan.some(q=>same(q,p)));
  assert(removed.length>0);
  assert.equal(r.manualPlan.length,b.manualPlan.length-removed.length);
  const freed=removed.reduce((s,p)=>s+p.count*p.add,0);
  assert.equal(b.manualCutTotal-r.manualCutTotal,freed);
  assert.equal(r.cutTotal-b.cutTotal,freed);
  assert.deepEqual(r.equalized,removed.map(p=>({amount:a[p.seats[0]-1],seats:p.seats})));
  const before=base(b),after=base(r),amounts=r.equalized.map(g=>g.amount);
  const first=Math.min(...amounts);
  const loss=gap(a,after);
  assert(loss<=2+1e-8&&Math.abs(loss-r.commonRateGap)<1e-8);
  let taken=0,returned=0;
  for(let i=0;i<a.length;i++){
    const d=after[i]-before[i];
    const group=removed.find(p=>p.seats.includes(i+1));
    if(group){
      assert(a[0]<a[i]&&a[i]<a.at(-1)&&group.seats.length>=3);
      assert(d>=0&&d<=group.add);
      assert(group.seats.every(s=>after[s-1]===after[i]));
    }else{
      if(a[i]<first||r.manualPlan.some(p=>p.seats.includes(i+1)))assert.equal(d,0);
      assert(Math.abs(d)<=100);
      if(d>0)taken+=d;else returned-=d;
    }
    for(let j=0;j<i;j++)if(a[j]!==a[i]){
      const pair=c=>Math.max(0,c[j]*a[i]-c[i]*a[j]);
      if(pair(after)>pair(before)){
        assert(amounts.includes(a[j]));
        assert(50*pair(after)<=a[i]*a[j]);
      }
    }
  }
  assert((!taken||!returned)&&taken+returned<=freed);
  counts[m+'Equalized']++;
  if(loss>0)counts[m+'MiddleRate']++;
  if(!r.manualPlan.length)counts[m+'NoExtras']++;
}
// Compare the actual red amounts and the volunteer instructions, not just
// the presence of a flag. The change must be explainable by a single
// transfer at the selected middle group, with no unrelated exceptions.
function compareField(a,L,G,m,b,r,counts){
  const tag=m+' '+a.join('/')+' L='+L+' G='+G;
  if(m==='old'||m==='fair'||b.state!=='cut'){
    assert.deepEqual(r,b,tag);
    return;
  }
  for(const key of ['state','T','ratio','finalEffectiveTotal','searchFallback'])
    assert.equal(r[key],b[key],tag);
  if(m==='high'){
    for(const key of ['median','reference','threshold','affectedSeats','cluster'])
      assert.deepEqual(r.highBetPolicy[key],b.highBetPolicy[key],tag);
  }
  const before=base(b),after=base(r);
  if(same(before,after)){
    assert.deepEqual(r.manualPlan,b.manualPlan,tag);
    assert.deepEqual(r.equalized,b.equalized,tag);
    assert.equal(r.sharedCut,undefined,tag);
    assert.equal(r.rateGap,b.rateGap,tag);
    return;
  }
  assert(r.equalized&&r.remainderAdjusted,tag);
  const removed=b.manualPlan.filter(p=>!r.manualPlan.some(q=>same(q,p)));
  assert(removed.length<=1,tag);
  assert.deepEqual(r.manualPlan,b.manualPlan.filter(p=>p!==removed[0]),tag);
  const freed=b.manualCutTotal-r.manualCutTotal;
  assert.equal(freed,removed.length?removed[0].count*100:0,tag);
  assert.equal(r.cutTotal-b.cutTotal,freed,tag);
  assert.equal(b.effectiveTotal-r.effectiveTotal,freed,tag);
  const share=r.sharedCut;
  const mid=share?share.middle:a[removed[0].seats[0]-1];
  const members=v=>a.flatMap((n,i)=>n===v?[i+1]:[]);
  const lower=a[a.indexOf(mid)-1];
  assert(lower<mid&&mid<a.at(-1),tag);
  if(removed.length){
    assert.equal(removed[0].add,100,tag);
    assert.deepEqual(removed[0].seats,members(mid),tag);
    counts[m+'Reduced']++;
    if(!r.manualCutTotal)counts[m+'Eliminated']++;
  }else{
    assert(share&&!b.manualCutTotal,tag);
  }
  const expected=new Set((b.equalized||[]).map(g=>g.amount));
  expected.add(mid);
  assert.deepEqual(r.equalized,[...expected].sort((x,y)=>x-y).map(amount=>({amount,seats:members(amount)})),tag);
  const mi=a.indexOf(mid),lo=mi-1;
  if(share){
    assert.deepEqual(share,{amount:lower,seats:members(lower),middle:mid},tag);
    assert(members(mid).length>=3,tag);
    assert(after[lo]*r.T<=lower*(r.T-L),tag);
    assert(after[lo]<=after[mi]&&after[mi]-after[lo]<100,tag);
    assert(!removed.length||freed>=100*share.seats.length,tag);
    assert(!b.manualPlan.some(p=>p.seats.includes(lo+1)),tag);
    counts[m+'Shared']++;
    if(before[lo]===0)counts[m+'FromZero']++;
  }else{
    assert.equal(members(mid).length,2,tag);
    assert.equal(freed,100,tag);
    assert((before[mi]+50)*r.T<=mid*(r.T-L),tag);
    counts[m+'Pair']++;
  }
  const balance=freed-100*(share?share.seats.length:2);
  let moved=0;
  for(let i=0;i<a.length;i++){
    const d=after[i]-before[i];
    assert(Math.abs(d)<=100,tag);
    if(a[i]<=mid){
      assert.equal(d,a[i]===(share?lower:mid)?100:0,tag);
    }else if(d){
      assert.equal(Math.sign(d),Math.sign(balance),tag);
      assert(!b.manualPlan.some(p=>p.seats.includes(i+1)),tag);
      if(!freed)assert(after[i]*r.T>=a[i]*(r.T-L),tag);
      moved+=d;
    }
    for(let j=0;j<i;j++)if(a[j]!==a[i]){
      const reverse=c=>Math.max(0,c[j]*a[i]-c[i]*a[j]);
      if(reverse(after)<=reverse(before))continue;
      if(share){
        assert(a[j]===lower&&a[i]===mid,tag);
        assert(reverse(after)*12<=a[j]*a[i]&&reverse(after)<=50*a[j],tag);
      }else{
        assert(a[j]===mid&&reverse(after)*50<=a[j]*a[i],tag);
      }
    }
  }
  assert.equal(moved,balance,tag);
  const worst=gap(a,after);
  assert(worst<=(share?100/12:2)+1e-8&&Math.abs(worst-r.commonRateGap)<1e-8,tag);
}
function run(name){
  const counts={tables:0,calculations:0,comparedV16:0,high:0,proportional:0,unchangedRed:0,
    voluntaryRateOnly:0,sameAsV24:0,keptTotal:0,keptRules:0,
    highEqualized:0,proportionalEqualized:0,highMiddleRate:0,proportionalMiddleRate:0,
    highNoExtras:0,proportionalNoExtras:0,highPair:0,proportionalPair:0,
    highShared:0,proportionalShared:0,highFromZero:0,proportionalFromZero:0,
    highReduced:0,proportionalReduced:0,highEliminated:0,proportionalEliminated:0};
  forEachTable(name,(a,L,G)=>{
    counts.tables++;
    const bets=a.map((amount,i)=>({amount,seat:i+1}));
    const tied=a.some((v,i)=>i&&v>G&&v===a[i-1]);
    for(const m of ['high','proportional','old','fair']){
      counts.calculations++;
      const current=v25(bets,L,G,m),prev=v24(bets,L,G,m);
      const prior=v26(bets,L,G,m);
      compareMiddle(a,m,current,prior,counts);
      compareField(a,L,G,m,prior,calc(a,L,G,m),counts);
      if(!tied||m==='fair'||m==='old'||prev.state!=='cut'){
        assert.deepEqual(current,prev);
        continue;
      }
      assert.equal(current.state,prev.state);
      assert.equal(current.finalEffectiveTotal,prev.finalEffectiveTotal);
      assert.equal(current.ratio,prev.ratio);
      assert.equal(current.searchFallback,prev.searchFallback);
      if(m==='high'){
        for(const key of ['median','reference','threshold','affectedSeats','cluster']){
          assert.deepEqual(current.highBetPolicy[key],prev.highBetPolicy[key]);
        }
      }
      const red=base(current),before=base(prev);
      const changed=!same(current.manualPlan,prev.manualPlan);
      assert.equal(!!current.remainderAdjusted,changed);
      if(!changed){
        assert.deepEqual(red,before);
        assert.equal(current.rateGap,prev.rateGap);
        if(!full)continue;
      }
      counts.comparedV16++;
      const old=v16(bets,L,G,m);
      if(!changed){
        if(same(old.manualPlan,prev.manualPlan))counts.sameAsV24++;
        else if(old.searchFallback||old.finalEffectiveTotal!==prev.finalEffectiveTotal)counts.keptTotal++;
        else counts.keptRules++;
        continue;
      }
      counts[m]++;
      assert(!old.searchFallback);
      assert.equal(old.finalEffectiveTotal,prev.finalEffectiveTotal);
      assert.deepEqual(current.manualPlan,old.manualPlan);
      assert.equal(current.manualCutTotal,old.manualCutTotal);
      assert.equal(current.minimumRateGap,prev.rateGap||0);
      const original=base(old);
      const amounts=new Map();
      for(const p of prev.manualPlan)amounts.set(p.seats[0],-p.add*p.count);
      for(const p of current.manualPlan)amounts.set(p.seats[0],(amounts.get(p.seats[0])||0)+p.add*p.count);
      // Sum transfers in each direction, without counting a move twice.
      const transfers=[...amounts.values()];
      const moved=(transfers.reduce((v,d)=>v+Math.abs(d),0)+Math.abs(current.manualCutTotal-prev.manualCutTotal))/2;
      for(let i=0;i<a.length;i++){
        assert(Math.abs(red[i]-before[i])<=moved,'unrelated red movement in '+a.join('/'));
        assert(red[i]>=Math.min(original[i],before[i])&&red[i]<=Math.max(original[i],before[i]));
        for(let j=0;j<i;j++)if(a[j]<a[i]){
          const pair=c=>Math.max(0,c[j]*a[i]-c[i]*a[j]);
          assert(pair(red)<=pair(before),'red rate reversal in '+a.join('/')+' '+m);
        }
      }
      if(same(red,before))counts.unchangedRed++;
      assert(gap(a,red)<=gap(a,before)+1e-8);
      if((current.rateGap||0)>(prev.rateGap||0)+1e-8){
        assert(current.manualCutTotal>0);
        counts.voluntaryRateOnly++;
      }
    }
  });
  assert.equal(counts.tables,totals[name]);
  assert.equal(counts.calculations,counts.tables*4);
  assert.equal(counts.comparedV16,counts.sameAsV24+counts.keptTotal+counts.keptRules+counts.high+counts.proportional);
  console.log(JSON.stringify({name,...counts}));
}
for(const cohort of names.length?names:Object.keys(totals))run(cohort);
