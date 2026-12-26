// node tests/gpt/v29-small.test.cjs [--full] [v2.8 calculator HTML]
// In addition to the two $10 chip cohorts, --full runs the seven older
// groups. Work entirely from a local copy or from the version in Git.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {calc,check,forEachTable,totals}=require('./v2-matrix.test.cjs');
const {tables}=require('./v28-tables.cjs');
const args=process.argv.slice(2),full=args.includes('--full');
const file=args.find(v=>v!=='--full');
const html=file?fs.readFileSync(file,'utf8'):
  execFileSync('git',['show','8901702:baccarat-cut-gpt.html'],{cwd:__dirname,encoding:'utf8'});
assert(html.includes('<span class="version">v2.8</span>'),'use the v2.8 calculator');
const prior=Function(html.slice(html.indexOf('const INPUT_UNIT'),html.indexOf('let currentBetScale'))+
  html.slice(html.indexOf('function computeSide('),html.indexOf('// ---- render result'))+';return computeSide')();
const sum=a=>a.reduce((s,v)=>s+v,0);

// Original ordering, before any relief. For an overage below $100 the
// only exact payment uses loose tens. Enumerate per-seat cuts in dollars.
// Equal bets are sorted by payment, with at most two payment levels.
function exactSmall(a,E,G){
 const path=[];
 function visit(i,due){
  if(i===a.length)return due===0;
  const min=i?path[i-1]:0;
  const max=Math.min(a[i]%100,a[i]-Math.min(G,a[i]),Math.floor(due/(a.length-i)));
  next:for(let take=min;take<=max;take+=10){
    let lower;
    for(let j=0;j<i;j++){
      if(a[j]<a[i]){
        if(a[j]-path[j]>a[i]-take)continue next;
      }else if(path[j]!==take){
        if(lower!==undefined&&lower!==path[j])continue next;
        lower=path[j];
      }
    }
    path[i]=take;
    if(visit(i+1,due-take))return true;
  }
  return false;
 }
 return visit(0,E);
}
function run(group,generate){
 const stats={group,tables:0,small:0,unchanged:0,oneChip:0,tie:0,tenSolo:0,tenTied:0,tenExact:0,lowerNoLongerNeeded:0,offerRemoved:0,otherModes:0};
 function test(a,L,G){
  const T=sum(a),E=T-L;
  const seats=a.map((amount,i)=>({amount,seat:i+1}));
  const small=E>0&&E<100&&sum(a.map(v=>Math.min(G,v)))<=L;
  const exact=small&&exactSmall(a,E,G);
  const top=a.at(-1);
  const ids=seats.filter(s=>s.amount===top).map(s=>s.seat);
  stats.tables++;
  if(small)stats.small++;
  for(const mode of ['high','proportional','old','fair']){
    const before=prior(seats,L,G,mode),r=calc(a,L,G,mode);
    if(mode==='old'||mode==='fair'){
      assert.deepEqual(r,before);
      stats.otherModes++;
      continue;
    }
    const count=mode==='high';
    if(!small||exact){
      assert.deepEqual(r,before);
      if(small){
        assert.equal(r.finalEffectiveTotal,L);
        assert(!r.singleChip&&!r.exchange&&!r.relief);
        if(count&&E===10)stats.tenExact++;
        if(E===10&&ids.length>1){
          assert.deepEqual(r.manualPlan,[{seats:ids,count:1,add:10}]);
          assert.equal(r.effectiveTotal,T);
        }
      }
      if(count)stats.unchanged++;
      continue;
    }
    const cc=check(a,L,G,r,mode);
    assert(top-G>=100);
    assert(r.singleChip&&!r.exchange&&r.finalEffectiveTotal===T-100);
    assert.equal(cc.c.at(-1),100);
    assert.equal(sum(cc.c),100);
    assert.equal(r.cutTotal,ids.length===1?100:0);
    assert.deepEqual(r.manualPlan,ids.length>1?[{seats:ids,count:1,add:100}]:[]);
    assert.equal(r.effectiveTotal,T-r.cutTotal);
    if(count){
      stats.oneChip++;
      if(ids.length>1)stats.tie++;
      if(E===10)stats[ids.length>1?'tenTied':'tenSolo']++;
      if(before.exchange)stats.offerRemoved++;
      if(before.rows.some(row=>row.amount<top&&(row.cut||before.manualPlan.some(p=>p.seats.includes(row.seat)))))stats.lowerNoLongerNeeded++;
    }
  }
 }
 generate((a,L,G)=>{try{test(a,L,G)}catch(e){console.error({a,L,G});throw e}});
 assert.equal(stats.oneChip+stats.unchanged,stats.tables);
 assert.equal(stats.otherModes,stats.tables*2);
 if(totals[group])assert.equal(stats.tables,totals[group]);
 if(group==='5000'||group==='8000')assert.equal(stats.tables,240000);
 console.log(JSON.stringify(stats));
}

run('boundary',test=>{
 for(const [L,G,p,q] of [[3000,300,400,1000],[5000,500,600,1600],[8000,1000,1100,2500]]){
  for(let E=-10;E<=120;E+=10){
    const rest=L+E-p-2*q;
    test([p,rest,q,q].sort((x,y)=>x-y),L,G);
    test([G,L+E-G],L,G);
    if(E>0)test([E,...Array(5).fill(L/5)],L,G);
    if(E>0&&E<=90){
      test([p,L-p-2*q,q,q+E].sort((x,y)=>x-y),L,G);
      test([G-10,G+10,L+E-2*G],L,G);
    }
  }
 }
 // Sweep both sides of the 90/100 boundary around guarantee floors,
 // exact $10 ties, close bets, multiple large tiers and custom limits.
 let seed=290100;
 const rng=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(n*seed/4294967296)};
 for(let i=0;i<16000;i++){
   const n=1+rng(8),G=100*rng(18),E=(i%13)*10,mid=G+10+10*rng(60);
   const a=Array.from({length:n},()=>[mid,mid+10*rng(15),10+10*rng(20),Math.max(10,G-10),mid+10*rng(900)][rng(5)]).sort((x,y)=>x-y);
   if(sum(a)>E)test(a,sum(a)-E,G);
 }
});
for(const L of [5000,8000])run(String(L),visit=>tables(L,a=>visit(a,L,L===5000?500:1000)));
if(full)for(const name of Object.keys(totals))run(name,test=>forEachTable(name,test));
