// Enumerate all common middle cuts for tables with one lower seat,
// 3–6 identical middle bets and one higher seat. Compare the eligibility
// of each $10 step directly, without using the app's search or cost model.
// Usage: node tests/gpt/v26-middle.test.cjs [v2.5 HTML] [v2.6 HTML]
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {previous:readPrior,checkField}=require('./v27-field.test.cjs');
const v26=readPrior(process.argv[3]);
const source=process.argv[2] ? fs.readFileSync(process.argv[2],'utf8') :
  execFileSync('git',['show','4449b2f:baccarat-cut-gpt.html'],{cwd:__dirname,encoding:'utf8'});
assert(source.includes('<span class="version">v2.5</span>'),'provide the v2.5 calculator');
const previous=Function(source.slice(source.indexOf('const INPUT_UNIT'),source.indexOf('let currentBetScale'))+
  source.slice(source.indexOf('function computeSide('),source.indexOf('// ---- render result'))+';return computeSide')();
const stats={tables:0,modes:0,split:0,choices:0,feasible:0,equalized:0,unchanged:0,boundary:0};
function load(r) {
  const base=r.rows.map(x=>x.cut),final=base.slice();
  // Within each group, put volunteers last for the high-mode comparison.
  for(const p of r.manualPlan)for(const seat of p.seats.slice(-p.count))final[seat-1]+=p.add;
  return {base,final};
}
function test(a,L,G) {
  stats.tables++;
  const k=a.length-2,first=a[0],mid=a[1],top=a.at(-1);
  const bets=a.map((amount,i)=>({amount,seat:i+1}));
  const high=previous(bets,L,G,'high');
  if(high.state!=='cut')return;
  const prop=previous(bets,L,G,'proportional'),threshold=high.highBetPolicy.threshold;
  function protects(h,p) {
    let diff=0;
    for(let i=0;i<a.length;i++) {
      if(a[i]<=threshold&&h.final[i]>p.final[i])return false;
      diff+=h.final[i]-p.final[i];
      if((i===0||i===k||i===k+1)&&diff>0)return false;
    }
    return true;
  }
  function alternatives(r) {
    const results=[],plan=r.manualPlan[0];
    if(!plan)return results;
    stats.split++;
    const budget=plan.count*plan.add,base=load(r).base;
    for(let cut=base[1];cut<=base[1]+plan.add;cut+=10) {
      stats.choices++;
      // The unchanged total determines the highest seat's cut exactly.
      const upper=base.at(-1)+budget-k*(cut-base[1]);
      if(Math.abs(upper-base.at(-1))>Math.min(100,budget))continue;
      if(cut%100>mid%100||upper%100>top%100)continue;
      if(mid-cut<Math.min(mid,G)||top-upper<Math.min(top,G))continue;
      if(base[0]>cut||cut>upper||first-base[0]>mid-cut||mid-cut>top-upper)continue;
      const candidate=[base[0],...Array(k).fill(cut),upper];
      let ok=true;
      for(const [i,j] of [[0,1],[0,k+1],[1,k+1]]) {
        const reverse=c=>Math.max(0,c[i]*a[j]-c[j]*a[i]);
        if(reverse(candidate)*50>a[i]*a[j]||(i===0&&reverse(candidate)>reverse(base)))ok=false;
        if(reverse(candidate)*50===a[i]*a[j])stats.boundary++;
      }
      if(ok){stats.feasible++;results.push({base:candidate,final:candidate});}
    }
    return results;
  }
  const propChoices=alternatives(prop),highChoices=alternatives(high);
  const newProp=v26(bets,L,G,'proportional'),newHigh=v26(bets,L,G,'high');
  const available=propChoices.filter(p=>[...highChoices,load(high)].some(h=>protects(h,p)));
  function check(actual,old,solutions,mode) {
    stats.modes++;
    const wanted=solutions.length>0,have=load(actual);
    const label=mode+' '+a.join('/')+' limit='+L+' guarantee='+G;
    assert.equal(Boolean(actual.equalized),wanted,label);
    if(wanted) {
      assert.equal(actual.manualCutTotal,0,label);
      assert(solutions.some(sol=>sol.base.every((n,i)=>have.base[i]===n)),label);
      stats.equalized++;
    } else {
      assert.deepEqual(have,load(old),label);
      stats.unchanged++;
    }
    assert.equal(actual.finalEffectiveTotal,old.finalEffectiveTotal,label);
  }
  check(newProp,prop,available,'proportional');
  check(newHigh,high,highChoices.filter(h=>protects(h,load(newProp))),'high');
  assert(protects(load(newHigh),load(newProp)));
  // Retain the independent v2.6 search checks above. Derive the only
  // possible v2.7 transfer from those checked results, then test live.
  checkField(a,L,G,newHigh,newProp);
}
for(const a of [[400,600,600,600,1300],[400,600,600,600,1200],
  [300,5000,5000,5000,10000],[300,5000,5000,5000,9900]])test(a,3000,300);
for(let [seed,count] of [[348257,42000],[890678,150000]]) {
  const rand=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return Math.floor(seed*n/4294967296);};
  for(let i=0;i<count;i++) {
    const unit=i%3===0?100:10,low=10*(1+rand(80));
    const mid=unit*(Math.floor(low/unit)+1+rand(2200/unit)),top=mid+unit*(1+rand(5200/unit));
    const a=[low,...Array(3+rand(4)).fill(mid),top],G=100*rand(9);
    const floor=a.reduce((s,v)=>s+Math.min(v,G),0);
    const L=[3000,5000,8000,10*(1+rand(900)),Math.max(floor+10*rand(90),10)][rand(5)];
    test(a,L,G);
  }
}
assert(stats.tables===192004&&stats.choices>1000000&&stats.boundary>0);
console.log(JSON.stringify(stats));
