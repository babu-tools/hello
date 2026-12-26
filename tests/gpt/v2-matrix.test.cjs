// Optional large regression run (Node.js, no npm packages).
// Run from any directory with node tests/gpt/v2-matrix.test.cjs.
// Counts include each cohort separately; different cohorts overlap.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.resolve(__dirname,'../../baccarat-cut-gpt.html'),'utf8');
const code=src.slice(src.indexOf('const INPUT_UNIT'),src.indexOf('let currentBetScale'))+src.slice(src.indexOf('function computeSide('),src.indexOf('// ---- render result'));
const [main,old,fair]=Function(code+';return [computeSide,computeSideOld,computeSideFair]')();
const sum=a=>a.reduce((p,v)=>p+v,0), bets=a=>a.map((amount,i)=>({amount,seat:i+1}));
const calc=(a,L=3000,G=300,m='high')=>(m==='old'?old:m==='fair'?fair:main)(bets(a),L,G,m);
// Preserve the original independent checks for the first (v2.7) pass.
const calcStrict=(a,L=3000,G=300,m='high')=>main(bets(a),L,G,m,false);
function cuts(r){
 if(!r.rows)return [];
 const c=r.rows.map(b=>b.cut);
 for(const {seats,count,add} of r.manualPlan||[]) for(const seat of seats.slice(-count))c[seat-1]+=add;

 return c;
}
function rng(seed){ return n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(n*seed/4294967296)} }
function* grid(values,n,arr=[],start=0){
 if(arr.length===n){yield arr.slice();return}
 for(let j=start;j<values.length;j++){arr.push(values[j]);yield*grid(values,n,arr,j);arr.pop()}
}
function check(a,L,G,r,m){
 const T=sum(a),floor=sum(a.map(v=>Math.min(G,v)));
 assert.equal(r.T,T);
 assert.equal(r.state,!a.length?'none':T<=L?'nocut':floor>L?'overflow':'cut');
 if(r.state==='overflow')assert.equal(r.floorSum,floor);
 if(!r.rows)return {};
 const fair=m==='fair',exchange=m==='exchange',budget=r.relief?100:0;
 const c=cuts(r),n=a.length,base=r.rows.map(v=>v.cut);
 assert.equal(r.rows.length,n);
 assert.equal(r.cutTotal,sum(base));assert.equal(r.effectiveTotal,T-sum(base));
 assert.equal(r.diff,r.effectiveTotal-L);
 const used=new Set();

 for(const p of r.manualPlan||[]){
   const seats=a.map((x,i)=>x===a[p.seats[0]-1]?i+1:0).filter(Boolean);
   assert.deepEqual(seats,p.seats);assert(!used.has(seats[0]));used.add(seats[0]);
   assert(p.count>0&&p.count<=p.seats.length&&Number.isInteger(p.count)&&p.add>0&&p.add<=100&&p.add%10===0);
   if(!r.relief)assert(p.count<p.seats.length);
   if(exchange)assert.equal(p.add,10);
 }
 if(r.state==='cut'){
  assert.equal(r.manualCutTotal,sum(c)-sum(base));assert.equal(r.finalEffectiveTotal,T-sum(c));
  assert.equal(r.remainder,Math.max(0,T-sum(base)-L));
 }
 let inv=0,common=0,cutInv=false,effInv=false,eq=false,split=false;
 for(let i=0;i<n;i++){
  const row=r.rows[i];assert.equal(row.seat,i+1);assert.equal(row.amount,a[i]);assert.equal(row.effective,a[i]-base[i]);
  for(let v of [base[i],c[i]]){
   assert(v>=0&&v%10===0&&v<=a[i]-Math.min(a[i],G));
   if(!fair&&!exchange&&v%100>a[i]%100)split=true;
  }
  for(let j=0;j<i;j++){
   if(a[i]===a[j]){
    if(base[i]!==base[j])eq=true;
    assert(Math.abs(c[i]-c[j])<=100);
    continue;
   }
   assert(a[i]>a[j]);
   if(c[i]+budget<c[j]||base[i]<base[j])cutInv=true;
   if(a[i]-c[i]+budget<a[j]-c[j]||a[i]-base[i]+budget<a[j]-base[j])effInv=true;
   if(c[i]*a[j]<c[j]*a[i])inv=Math.max(inv,100*(c[j]/a[j]-c[i]/a[i]));
   if(base[i]*a[j]<base[j]*a[i])common=Math.max(common,100*(base[j]/a[j]-base[i]/a[i]));
  }
 }
 // Each tie group's cut multiset is unchanged by the operator's choice.
 const gap=L-(T-sum(c));
 assert(gap>=0&&!cutInv&&!effInv&&!eq&&!split);if(fair)assert.equal(inv,0);
 return {gap,inv,common,c,base};
}
function checkRelief(a,L,G,m,r,prev,cc=check(a,L,G,r,m)){
 const prior=check(a,L,G,prev,m);
 const {exchange,singleChip,...display}=r;
 const E=sum(a)-L;
 const max=a.at(-1);
 const one=E>0&&E<100&&prior.gap>0&&sum(prior.c)>=100&&max-G>=100;
 assert.equal(!!singleChip,one);
 if(one){
   const seats=a.flatMap((v,i)=>v===max?[i+1]:[]);
   assert.equal(sum(cc.c),100);
   assert.equal(cc.gap,100-E);
   assert.equal(cc.c.at(-1),100);
   assert.equal(r.cutTotal,seats.length>1?0:100);
   assert.deepEqual(r.manualPlan,seats.length>1?[{seats,count:1,add:100}]:[]);
   assert.equal(r.effectiveTotal,sum(a)-r.cutTotal);
   assert.equal(r.rateGap,undefined);
 }
 assert.equal(Boolean(exchange),cc.gap>0&&!one);
 if(exchange){
   assert(exchange.exchanged&&exchange.state==='cut'&&!exchange.exchange&&!exchange.relief);
   const alt=check(a,L,G,exchange,'exchange');
   assert.equal(alt.gap,0);
   assert.equal(exchange.finalEffectiveTotal,L);
   assert(exchange.manualCutTotal<=70);
   assert(Math.abs(alt.inv-(exchange.rateGap||0))<1e-8);
   let shift=0;
   for(let i=0;i<a.length;i++){
     assert(alt.c[i]<=cc.base[i]+100);
     shift+=alt.c[i]-prior.c[i];
     if(a[i]!==a[i+1]){assert(shift<=0);shift=0}
   }
 }
 if(!r.relief){
   assert.deepEqual(display,prev);
   return prior;
 }
 assert(prior.gap>cc.gap&&r.relief.saved===prior.gap-cc.gap);
 assert(!r.remainderAdjusted&&!r.equalized&&!r.sharedCut);
 assert(r.manualCutTotal<=100);
 let raised=0,redBalanceCrossed=false;
 for(let i=0;i<a.length;i++){
   assert(Math.abs(cc.base[i]-prior.base[i])<=100);
   assert((cc.c[i]-cc.base[i])%100<=(a[i]-cc.base[i])%100);
   raised+=Math.max(0,cc.c[i]-prior.c[i]);
   for(let j=0;j<i;j++)if(a[j]<a[i]){
     if(a[j]-cc.base[j]>a[i]-cc.base[i])redBalanceCrossed=true;
     const oldGap=prior.base[j]*a[i]-prior.base[i]*a[j];
     const gap=cc.base[j]*a[i]-cc.base[i]*a[j];
     if(gap>0&&gap>oldGap)assert(gap*50<=a[i]*a[j]);
   }
 }
 assert.equal(raised,r.relief.raised);
 assert(raised<=100);
 if(redBalanceCrossed){
   assert.equal(raised,0);
   assert(cc.base.every((v,i)=>v<=prior.base[i]));
 }
 return prior;
}
// Inputs in ascending order. Enumerate exact final balances, in $10 units, without
// the app's ideal ±300 or total +900 cutoffs. Used to find a witness or exclude
// every better total. For the last group try only splits giving the requested sum.
function exact(a,L,G,mode='high'){
 const b=a.map(v=>v/10),n=b.length,f=G/10;
 const fair=mode==='fair',rate=fair||mode==='rate',out=[];
 const suffix=[...b,0],floors=[...b,0];for(let i=n-1;i>=0;i--){
  suffix[i]+=suffix[i+1];floors[i]=Math.min(b[i],f)+floors[i+1];
 }
 const dead=new Set();
 function visit(i,left,prevMin,prevMax){
  if(i===n)return left===0;
  if(left<Math.max((n-i)*prevMax,floors[i])||left>suffix[i])return false;
  const key=i+'/'+left+'/'+prevMin+'/'+prevMax;if(dead.has(key))return false;
  let j=i+1;const v=b[i];while(j<n&&b[j]===v)j++;
  const k=j-i;
  // The smallest balance in this group determines the largest permitted next cut difference.
  const min=Math.max(Math.min(v,f),prevMax,Math.ceil((left-suffix[j]-(fair?0:(k-1)*10))/k),fair?Math.ceil(left*v/suffix[i]):0);
  const max=Math.min(v,i?v-b[i-1]+prevMin:v,rate&&i?Math.floor(v*prevMin/b[i-1]):v);
  const u=Math.min(max,Math.floor(left/(n-i)));
  if(u<min)return false;
  for(let x=min;x<=u;x++){
   if(!fair&&x%10>v%10)continue;
   const rest=left-k*x;
   if(rest>suffix[j]+(k-1)*10) continue;
   if(visit(j,rest,x,x)){
    for(let t=i;t<j;t++)out[t]=(v-x)*10;
    return true;
   }
   if(fair||k===1)continue;
   for(let y=x+1;y<=Math.min(max,x+10);y++){
    if(y%10>v%10)continue;
    for(let num=1;num<k;num++){
     if(visit(j,rest-num*(y-x),x,y)){
      for(let t=i;t<j;t++)out[t]=(v-(t<i+num?y:x))*10;
      return true;
     }
    }
   }
  }
  dead.add(key);return false;
 }
 return visit(0,L/10,0,0)?out:null;
}
function better(a,L,G,total,mode){
 for(let target=L;target>total;target-=10){
  let alt=exact(a,target,G,mode);if(alt)return {alt,target};
 }
 return null;
}

const hundred=[300,400,500,600,700,800,1000,1200,1500,2000,3000,5000,10000];
const mixed=[300,400,410,450,460,500,550,610,800,1000,1500,3000];
const presets={A:[3000,300],B:[5000,500],D:[8000,1000],mix:[3000,300]};
const totals={A:203476,B:203476,D:203476,mix:125957,target:302322,stress:24961,edge:17999};
function run(name){
 const stats={};
 const hit=k=>stats[k]=(stats[k]||0)+1;
 function test(a,L,G){
  hit('total');
  const results={};
  let h;
  for(const m of ['high','prop','old','fair']){
   const r=calc(a,L,G,m),cc=check(a,L,G,r,m);
   if(m==='high'){hit(r.state);h=r}
   if(r.state!=='cut')continue;
   assert(Math.abs((r.rateGap||0)-cc.inv)<1e-8);
   if(r.relief||r.exchange||r.singleChip){
     assert(m==='high'||m==='prop');
     const prev=calcStrict(a,L,G,m);
     const prior=checkRelief(a,L,G,m,r,prev,cc);
     if(r.relief)hit(m+'Relief');
     if(r.exchange)hit(m+'Exchange');
     if(r.singleChip)hit(m+'OneChip');
     cc.strictMin=prev.remainderAdjusted?prev.minimumRateGap:prior.inv;
     cc.strictGap=prior.gap;
   }
   if(r.remainderAdjusted){
     assert((m==='prop'||m==='high')&&a.some((v,i)=>i&&v===a[i-1]));
     if(r.equalized){
       assert(r.equalized.length>0&&cc.common<=(r.sharedCut?100/12:2)+1e-8);
       assert(Math.abs(cc.common-r.commonRateGap)<1e-8);
       for(const group of r.equalized){
         const seats=a.flatMap((v,i)=>v===group.amount?[i+1]:[]);
         assert(group.amount>a[0]&&group.amount<a[a.length-1]&&seats.length>=2);
         assert.deepEqual(group.seats,seats);
         assert(!r.manualPlan.some(p=>p.seats.includes(seats[0])));
         if(seats.length===2){
           assert(!r.sharedCut);
           assert((cc.base[seats[0]-1]-50)*r.T<=group.amount*(r.T-L));
           hit(m+'Pair');
         }
       }
       if(r.sharedCut){
         const {amount,seats,middle}=r.sharedCut;
         const first=a.indexOf(middle),low=seats[0]-1;
         assert(first>0&&a[first-1]===amount&&a[first+2]===middle);
         assert.deepEqual(seats,a.flatMap((v,i)=>v===amount?[i+1]:[]));
         assert(r.equalized.some(g=>g.amount===middle));
         assert(!r.manualPlan.some(p=>p.seats.includes(low+1)));
         assert(cc.base[low]>=100&&cc.base[low]*r.T<=amount*(r.T-L));
         assert(cc.base[low]<=cc.base[first]&&cc.base[first]-cc.base[low]<100);
         const reversal=cc.base[low]*middle-cc.base[first]*amount;
         assert(reversal*12<=amount*middle&&reversal<=50*amount);
         hit(m+'Shared');
       }
       hit(m+'Equalized');
       if(cc.common>0)hit(m+'MiddleRate');
       if(!r.manualPlan.length)hit(m+'NoExtras');
     }else{
       assert(cc.common<=r.minimumRateGap+1e-8);
       hit(m+'Restored');
     }
     if(cc.inv>Math.max(r.minimumRateGap,cc.common)+1e-8){
       assert(r.manualPlan.length>0);
       hit(m+'VolunteerRate');
     }
   }
   cc.minimum=cc.strictMin??(r.remainderAdjusted?r.minimumRateGap:cc.inv);
   if(!r.relief)assert(cc.common<=cc.inv+1e-8&&cc.minimum<=cc.inv+1e-8);
   if(cc.gap)hit(m+'Gap');
   if(cc.inv)hit(m+'Rate');
   if(r.manualPlan.length)hit(m+'Manual');
   results[m]=cc;
  }
  if(h.state!=='cut')return;
  const A=results.high,P=results.prop,O=results.old,F=results.fair;
  // Compare the displayed red cuts for the two modes, independently of
  // each mode's planned extras. Include all equal seats in a single line.
  const changes=h.highBetPolicy.commonChanges;
  let next=0;
  for(let first=0;first<a.length;){
   let end=first+1;
   while(end<a.length&&a[end]===a[first])end++;
   let diff=0;
   for(let j=first;j<end;j++)diff+=A.base[j]-P.base[j];
   if(diff){
    const entry=changes[next++];
    assert.equal(entry.amount,a[first]);
    assert.equal(entry.delta,diff);
    assert.equal(entry.seats.length,end-first);
    for(let j=first;j<end;j++)assert.equal(entry.seats[j-first],j+1);
   }
   first=end;
  }
  assert.equal(next,changes.length);
  assert(A.gap===P.gap&&P.gap<=O.gap);
  assert((A.strictGap??A.gap)===O.gap&&(P.strictGap??P.gap)===O.gap);
  assert.equal(!!h.exchange,A.gap>0&&!h.singleChip);
  if(sum(a)-L>=100)assert(!h.singleChip);
  if(sum(a)-L<100&&O.gap>0&&a.at(-1)-G>=100)assert.equal(sum(A.c),100);
  // All three modes still find the same unconstrained rate optimum.
  // Volunteer changes and the bounded middle exception are checked above.
  assert(Math.abs(A.minimum-P.minimum)<1e-8&&Math.abs(P.minimum-O.inv)<1e-8);
  let delta=0;
  for(let i=0;i<a.length;i++){
   delta+=A.c[i]-P.c[i];
   if(a[i]!==a[i+1])assert(delta<=0);
   if(a[i]<=h.highBetPolicy.threshold)assert(A.c[i]<=P.c[i]);
  }
  if(h.highBetPolicy.affectedSeats.length)hit('flag');
  if(A.c.some((v,i)=>v!==P.c[i]))hit('changed');
  if(h.highBetPolicy.cluster)hit('cluster');
  if(A.inv>=10-1e-8)hit('rate10');
  if(['A','B','D'].includes(name))assert.equal(A.gap,0);
  if(name!=='edge'&&name!=='stress'){
    if(O.gap)assert(!better(a,L,G,L-O.gap,'high'));
    if(A.minimum)assert(!exact(a,L-O.gap,G,'rate'));
    if(F.gap)assert(!better(a,L,G,L-F.gap,'fair'));
  }
 }
 forEachTable(name,test);
 assert.equal(stats.total,totals[name]);
 if(name==='A'){
   assert.equal(stats.oldRate,6820);
   assert(stats.highRestored>0&&stats.highVolunteerRate>0);
   assert(stats.highEqualized>0&&stats.highMiddleRate>0&&stats.propEqualized>0);
   assert(stats.highPair>0&&stats.propPair>0&&stats.highShared>0&&stats.propShared>0);
 }
 console.log(JSON.stringify({name,...stats}));
}

function forEachTable(name,test){
 const rand=rng(1245789),seen=new Set();
 if(presets[name]){
  const [L,G]=presets[name];
  for(let n=2;n<=8;n++)for(const a of grid(name==='mix'?mixed:hundred,n))test(a,L,G);
 }else if(name==='target'){
  const values=[300,310,400,410,500,510,600,610,700,710,800,810];
  for(let n=2;n<=8;n++)for(const a of grid(values,n-1))
   for(const top of [1000,1200,1500,2000,2500,3000])test([...a,top],3000,300);
 }else{
  for(let i=0;i<(name==='edge'?18000:25000);i++){
   let a,g,l;
   if(name==='edge'){
    const n=3+rand(6);g=rand(7)*100;const u=10*(40+rand(800));
    a=Array.from({length:n},()=>u+10*rand(12));
    l=[3000,5000,8000,10*(1+rand(sum(a)/10)),Math.max(10,sum(a)-10*rand(50)),g*n+10*rand(60)+10][rand(6)];
   }else{
    const n=1+rand(8);g=rand(11)*100;const unit=(1+rand(400))*10;
    a=Array.from({length:n},()=>rand(3)?(1+rand(1200))*10:unit);
    l=[3000,5000,8000,10*(1+rand(sum(a)/10)),Math.max(10,sum(a)-10*rand(35)),sum(a.map(v=>Math.min(g,v)))+10*rand(120)+10][rand(6)];
   }
   a.sort((a,b)=>a-b);const id=[l,g,...a].join('/');if(seen.has(id))continue;seen.add(id);
   test(a,l,g);
  }
 }
}
module.exports={forEachTable,totals,calc,calcStrict,check,checkRelief,cuts};
if(require.main===module){
 for(const cohort of process.argv.length>2?process.argv.slice(2):Object.keys(totals))run(cohort);
}
