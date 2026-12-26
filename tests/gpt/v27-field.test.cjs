// node tests/gpt/v27-field.test.cjs [path to a local v2.6 HTML]
// Only three different bets: once the lower and middle red amounts are
// fixed, the amount left for the upper group is uniquely determined.
// This oracle works in dollars from visible v2.6 outputs. It never calls
// the app's optimizer or reads the new adjustment flags to decide a cut.
'use strict';
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
// Test the v2.7 stage independently of any subsequent excess adjustment.
const {calcStrict:calc}=require('./v2-matrix.test.cjs');

function previous(file){
  const source=file?fs.readFileSync(file,'utf8'):
    execFileSync('git',['show','4762fb7:baccarat-cut-gpt.html'],{cwd:__dirname,encoding:'utf8'});
  assert(source.includes('<span class="version">v2.6</span>'),'provide the v2.6 calculator');
  return Function(source.slice(source.indexOf('const INPUT_UNIT'),source.indexOf('let currentBetScale'))+
    source.slice(source.indexOf('function computeSide('),source.indexOf('// ---- render result'))+';return computeSide')();
}
const stats={tables:0,modes:0,retained:0,pairs:0,shared:0,fromZero:0,keptZero:0,
  volunteersDropped:0,exactQuota:0,exactGap:0,highGuard:0};
function visible(r){
  const red=r.rows.map(row=>row.cut),end=red.slice();
  for(const q of r.manualPlan)for(const seat of q.seats.slice(-q.count))end[seat-1]+=q.add;
  return {red,end,extras:r.manualPlan};
}
function checkField(a,L,G,high,prop){
  const [low,mid,top]=new Set(a),i=a.indexOf(mid),j=a.indexOf(top);
  const k=j-i,n=a.length,total=a.reduce((x,y)=>x+y,0);
  assert(i>0&&k>=2&&j<n&&new Set(a).size===3);
  const beforeH=visible(high),beforeP=visible(prop);
  const threshold=high.highBetPolicy.threshold;
  function protects(h,p){
    let diff=0;
    for(let s=0;s<n;s++){
      if(a[s]<=threshold&&h.end[s]>p.end[s])return false;
      diff+=h.end[s]-p.end[s];
      if(a[s]!==a[s+1]&&diff>0)return false;
    }
    return true;
  }
  function proposal(b){
    const extra=b.extras.find(q=>q.seats.includes(i+1));
    if(extra&&extra.add!==100)return null;
    const next=b.red.slice(),volunteers=extra?extra.count:0;
    if(k===2){
      if(!extra||(b.red[i]+50)*total>mid*(total-L))return null;
      next.fill(b.red[i]+100,i,j);
    }else{
      if(extra?volunteers<i:b.extras.length>0)return null;
      if(b.end[i-1]!==b.red[0])return null;
      next.fill(b.red[0]+100,0,i);
      if(next[0]*total>low*(total-L)||next[i]-next[0]>=100)return null;
    }
    const shift=(volunteers-(k===2?2:i))*100/(n-j);
    if(shift%10||Math.abs(shift)>100)return null;
    if(shift&&b.red[j]!==b.end[n-1])return null;
    if(shift)next.fill(b.red[j]+shift,j,n);
    if(!extra&&next[j]*total<top*(total-L))return null;
    const extras=b.extras.filter(p=>p!==extra),end=next.slice();
    for(const p of extras)for(const seat of p.seats.slice(-p.count))end[seat-1]+=p.add;
    for(let s=0;s<n;s++){
      if(next[s]<0||end[s]>a[s]-Math.min(a[s],G))return null;
      if(next[s]%100>a[s]%100||end[s]%100>a[s]%100)return null;
      for(let t=0;t<s;t++)if(a[t]<a[s]){
        if(end[t]>next[s]||a[t]-next[t]>a[s]-end[s])return null;
        const reverse=c=>Math.max(0,c[t]*a[s]-c[s]*a[t]);
        const gap=reverse(next);
        if(gap*(k===2?50:12)>a[t]*a[s])return null;
        if(gap<=reverse(b.red))continue;
        if(k===2){
          if(a[t]!==mid)return null;
        }else if(a[t]!==low||a[s]!==mid||gap>low*50)return null;
      }
    }
    return {red:next,end,extras};
  }
  const hc=proposal(beforeH),pc=proposal(beforeP);
  const wantP=pc&&(protects(beforeH,pc)||(hc&&protects(hc,pc)))?pc:beforeP;
  const wantH=hc&&protects(hc,wantP)?hc:beforeH;
  assert(protects(wantH,wantP));
  if((pc&&pc!==wantP)||(hc&&hc!==wantH))stats.highGuard++;
  for(const [mode,b,want] of [['high',beforeH,wantH],['proportional',beforeP,wantP]]){
    const r=calc(a,L,G,mode);
    const label=mode+' '+a.join('/')+' L='+L+' G='+G;
    assert.deepEqual(visible(r),want,label);
    assert.equal(r.finalEffectiveTotal,high.finalEffectiveTotal,label);
    stats.modes++;
    if(b===want)stats.retained++;
    else if(k===2)stats.pairs++;
    else{
      stats.shared++;
      if(!b.red[0])stats.fromZero++;
      if(want.red[0]*total===low*(total-L))stats.exactQuota++;
      if((want.red[0]*mid-want.red[i]*low)*12===mid*low)stats.exactGap++;
    }
    if(!b.red[0]&&!want.red[0])stats.keptZero++;
    if(b.extras.length>want.extras.length)stats.volunteersDropped++;
  }
}
module.exports={previous,checkField};
if(require.main===module){
  const v26=previous(process.argv[2]),seen=new Set();
  function test(lo,nl,mid,nm,hi,nh,L=3000,G=300){
    const key=[lo,nl,mid,nm,hi,nh,L,G].join('/');
    if(seen.has(key))return;
    seen.add(key);
    const a=[...Array(nl).fill(lo),...Array(nm).fill(mid),...Array(nh).fill(hi)];
    const bets=a.map((amount,i)=>({amount,seat:i+1}));
    const h=v26(bets,L,G,'high');
    stats.tables++;
    if(h.state!=='cut'){
      for(const m of ['high','proportional'])assert.deepEqual(calc(a,L,G,m),h,key);
      return;
    }
    checkField(a,L,G,h,v26(bets,L,G,'proportional'));
  }
  // Exhaust every $50 step in these ranges, including non-cut tables.
  for(let mid=400;mid<=1800;mid+=50)for(let low=300;low<mid;low+=50)
    for(let high=mid+50;high<=3000;high+=50)for(let k=2;k<=6;k++)test(low,1,mid,k,high,1);
  const grid=stats.tables;
  // $10 steps surrounding each submitted table, including changes of
  // headcount, discontinuities at whole chips and the exact quota.
  for(const [l,m,h] of [[400,700,1500],[1300,1600,2000],[400,600,2000],[400,600,1800],[400,700,1800]])
    for(let k=2;k<=6;k++)for(let lo=l-100;lo<Math.min(l+110,m);lo+=10)
      for(let hi=h-200;hi<=h+200;hi+=10)for(let mid=m-30;mid<=m+30;mid+=10)
        if(lo<mid&&hi>mid)test(lo,1,mid,k,hi,1);
  const near=stats.tables-grid;
  // Additional ties on either side. Vary guarantees, limits and chips.
  let seed=270073;
  const rand=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return Math.floor(seed*n/4294967296);};
  for(let t=0;t<65000;t++){
    const u=t%2?100:10,l=u*(1+rand(1600/u)),m=l+u*(1+rand(1200/u)),h=m+u*(1+rand(4200/u));
    const nl=1+rand(3),nh=1+rand(3),nm=2+rand(7-nl-nh),G=rand(9)*100;
    const L=[3000,5000,8000,(1+rand(1100))*10][rand(4)];
    test(l,nl,m,nm,h,nh,L,G);
  }
  assert(stats.modes===stats.retained+stats.pairs+stats.shared);
  assert(stats.keptZero&&stats.fromZero&&stats.exactGap&&stats.exactQuota&&stats.volunteersDropped&&stats.highGuard);
  console.log(JSON.stringify({grid,near,other:stats.tables-grid-near,...stats}));
}
