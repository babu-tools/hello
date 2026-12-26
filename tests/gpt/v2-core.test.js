// jsc tests/gpt/v2-core.test.js -- baccarat-cut-gpt.html
// The fixture totals were computed independently by enumerating balances.
// Test full final instructions, including every possible human seat choice.
var setup=readFile('tests/gpt/cut-core.test.js').split('// ---- 2. テスト用ヘルパ ----')[0];
eval(setup);
var manualSource=readFile('tests/gpt/manual-cut.test.js');
eval(['assert','bets','combinations','verify'].map(name=>extractFunction(manualSource,name)).join('\n'));
function finalCuts(r) {
  var values=r.rows.map(row=>row.cut);
  for (const p of r.manualPlan||[]) {
    for (const s of p.seats.slice(-p.count)) values[s-1]+=p.add;
  }
  return values;
}
function inversion(a,c) {
  var gap=0;
  for(let i=0;i<a.length;i++) for(let j=0;j<a.length;j++) {
    if(a[i]<a[j]) gap=Math.max(gap,(c[i]*a[j]-c[j]*a[i])/(a[i]*a[j]));
  }
  return gap*100;
}
function known(a,expected,mode='high',L=3000,G=300) {
  var r=computeSide(bets(a),L,G,mode);
  if(mode!=='fair')verify(r,L,G);
  assert(JSON.stringify(finalCuts(r))===JSON.stringify(expected),mode+' '+a.join('/')+' expected '+expected+' got '+finalCuts(r));
  assert(Math.abs((r.rateGap||0)-inversion(a,expected))<1e-8,'rate gap '+a);
  return r;
}
known([8000,1000,500,300],[6100,500,200,0]);
known([400,1000,2000],[0,100,300]);
known([700,1200,2000],[100,300,500]);
known([800,1200,1200,2000,2000],[400,700,700,1200,1200]);
known([400,400,400,410,800,1000],[0,0,0,10,100,300]);
known([500,510,600,610,610,1200],[0,10,100,110,110,700]);
known([1500,1200,1000,800],[600,400,300,200]);
known([600,1000,5000],[200,500,2900]);
known([800,10000],[300,7500]);
known([800,10010],[300,7510]);
known([1000,400,1800,800,1600,400,500],[500,100,1200,400,1000,100,200]);
known([1000,1000,10000,10000],[600,600,8900,8900]);
// A new, smaller gap cannot erase the existing high tier.
known([400,1200,5000,10000],[100,800,3900,8800]);
known([400,1210,5000,10000],[100,810,3900,8800]);
known([75000,53000,91000,11000],[38400,17600,54000,0],'high',120000,300);
known([1000,1000,10000,10000],[700,700,8800,8800],'proportional');
known([410,500,3000],[10,100,800],'old');
known(Array(8).fill(400),[0,0,0,0,0,0,100,100],'old');
known([300,410,500,500,500,500,500,500],[0,110,200,200,200,200,200,200],'old');
const recovered=known([300,410,500,500,500,500,500,500],[0,10,100,100,100,100,100,200]);
assert(recovered.relief.saved===600&&recovered.relief.raised===0&&recovered.manualCutTotal===100,'return $600 without shifting the burden');
known([300,700,700,700,800],[0,0,0,100,100]);
known([300,700,700,700,800],[0,40,40,40,80],'fair');
// v1.6 extras may change the volunteer's rate. These two-seat groups
// still have the v2.5 protection, before any volunteer is known.
var volunteer=known([460,460,550,3000],[60,100,110,1200]);
assert(volunteer.manualCutTotal===40&&volunteer.rows[1].cut===60&&volunteer.effectiveTotal===3040,'$40 additional, not assigned');
assert(volunteer.cutTotal===1430&&volunteer.rateGap>1.73&&volunteer.rateGap<1.74,'common total and voluntary rate');
known([460,460,550,2500],[20,50,100,800]);
var moved=known([400,400,800,1000,1000],[0,100,100,200,200]);
assert(JSON.stringify(moved.manualPlan)==='[{"seats":[1,2],"count":1,"add":100}]','move candidate group only');
known([400,400,800,1000,1000],[0,100,100,200,200],'proportional');
known([400,400,400,500,500,1000],[0,0,0,0,100,100]);
known([460,460,550,550,800,800,800],[110,110,150,150,300,300,300]);
known([400,460,460,550,1000,2000],[100,130,130,210,400,900]);
// Restoring $20 of extras must not move the $1,500 seat by $400.
known([400,400,460,460,460,550,1500],[0,0,60,60,60,150,900]);
// The operator chose five distinct tables in six comparisons. These are
// the red amounts themselves. A volunteer must not be silently assigned.
const fieldChoices=[
  [[400,700,700,700,1500],[0,200,200,200,400]],
  [[1300,1600,1600,2000],[600,900,900,1100]],
  [[400,600,600,600,2000],[100,100,100,100,800]],
  [[400,600,600,600,1800],[100,100,100,100,600]],
  [[400,700,700,700,1800],[100,200,200,200,600]]
];
for(const [a,expected] of fieldChoices)for(const mode of ['high','proportional']){
  const field=known(a,expected,mode);
  assert(!field.manualCutTotal&&field.effectiveTotal===3000,'field case: red only '+a);
  assert(JSON.stringify(field.rows.map(r=>r.cut))===JSON.stringify(expected),'red amounts '+a);
}
// Every seating of each case on the eight-seat table, including gaps at
// the start or end. A role follows the amount, never the seat number.
let layouts=0;
for(const [a,expected] of fieldChoices){
  const options=[...new Set([0,...a])];
  const remaining=options.map(x=>x===0?8-a.length:a.filter(v=>v===x).length);
  const table=[];
  function place(){
    if(table.length<8){
      for(let i=0;i<options.length;i++)if(remaining[i]){
        remaining[i]--;table.push(options[i]);
        place();
        table.pop();remaining[i]++;
      }
      return;
    }
    layouts++;
    for(const mode of ['high','proportional']){
      const r=computeSide(bets(table).filter(b=>b.amount),3000,300,mode);
      assert(r.rows.length===a.length&&r.effectiveTotal===3000&&!r.manualPlan.length,'field seating '+table);
      for(const row of r.rows){
        assert(row.amount===table[row.seat-1]&&row.cut===expected[a.indexOf(row.amount)],'cut follows bet '+table);
      }
      for(const group of [...(r.equalized||[]),...(r.sharedCut?[r.sharedCut]:[])]){
        const ids=table.flatMap((v,i)=>v===group.amount?[i+1]:[]);
        assert(group.seats.join()===ids.join(),'correct seats in detail '+table);
      }
    }
  }
  place();
}
assert(layouts===5320,'all distinct eight-seat layouts');
print('✅ 回答5卓の席順と空席の全配置 '+layouts+'通り × 2方式');
for(const mode of ['high','proportional']){
  // The $400 seat's proportional share crosses $100 between the first
  // two examples. A higher total alone does not force it to participate.
  assert(!known([400,600,600,600,1790],[0,100,100,100,690],mode).sharedCut,'below quota');
  const exact=known([400,600,600,600,1800],[100,100,100,100,600],mode);
  assert(exact.sharedCut.amount===400&&exact.sharedCut.middle===600&&
    Math.abs(exact.commonRateGap-100/12)<1e-8,'exact quota and rate boundary');
  known([400,600,600,600,1810],[100,100,100,100,610],mode);
  known([400,600,600,600,2100],[0,200,200,200,700],mode);
  known([500,600,600,600,1800],[100,100,100,100,700],mode);
  known([400,610,610,610,1800],[100,110,110,110,600],mode);
  known([400,400,500,500,500,1000,1000],[100,100,100,100,100,400,400],mode);
  known([600,1800,600,400,600],[100,600,100,100,100],mode);
  const tied=known([400,600,600,1600],[0,0,100,100],mode);
  assert(tied.manualCutTotal===100&&!tied.equalized,'do not raise every two-seat cut');
  const small=known([10,60,60,250],mode==='high'?[0,10,20,150]:[0,20,30,130],mode,200,0);
  assert(small.manualCutTotal===10,'keep a small voluntary extra');
}
known([1300,1600,1600,2000],[600,800,900,1200],'old');
known([1300,1600,1600,2000],[690,860,860,1090],'fair');
// Three ordinary $600 seats can take the same cut. The difference from
// the $1,300 seat is only 1.28 percentage points and removes two extras.
for(const mode of ['high','proportional']){
  const mid=known([400,600,600,600,1300],[0,100,100,100,200],mode);
  assert(mid.manualPlan.length===0&&mid.manualCutTotal===0,'equal middle cuts without volunteers');
  assert(mid.cutTotal===500&&mid.effectiveTotal===3000,'exact total from red cuts');
  assert(mid.rateGap>1.28&&mid.rateGap<1.29,'actual rate difference');
  assert(mid.equalized.length===1&&mid.equalized[0].seats.join(',')==='2,3,4','which seats are equalized');
  known([300,600,600,600,1800],[0,100,100,100,600],mode);
  known([300,600,600,600,600,1000],[0,100,100,100,100,300],mode);
  known([300,700,700,700,700,700,1200],[0,300,300,300,300,300,500],mode);
  known([300,800,800,800,800,800,800,2300],[0,500,500,500,500,500,500,1400],mode);
  known([600,1300,600,400,600],[100,200,100,0,100],mode);
  // 16.67% versus 8.33% is not a small difference.
  assert(known([400,600,600,600,1200],[0,0,100,100,200],mode).manualCutTotal===200,'keep split over threshold');
  // Exact boundary, and a slightly larger gap (90% versus 87.88%).
  assert(known([300,5000,5000,5000,10000],[0,4500,4500,4500,8800],mode).equalized,'2 points included');
  assert(!known([300,5000,5000,5000,9900],[0,4400,4500,4500,8800],mode).equalized,'over 2 points excluded');
}
known([400,600,600,600,1300],[0,0,100,100,300],'old');
known([400,600,600,600,1300],[50,80,80,80,210],'fair');
var partial=known([300,450,450,450,550,1000,1000],[0,120,120,120,140,300,400]);
assert(partial.manualPlan.length===1&&partial.manualPlan[0].seats.join(',')==='6,7','other volunteers unchanged');
assert(partial.manualCutTotal===100&&partial.effectiveTotal===3100,'only uncollected extra remains');
// Two distinct mid-table triples may both have volunteers. Check both
// a simultaneous solution and one where the second group must stay split.
var both=known([130,1090,1090,1090,1910,1910,1910,3730],
  [30,700,700,700,1300,1300,1300,2520],'proportional',4310,0);
assert(both.equalized.map(g=>g.amount).join(',')==='1090,1910'&&!both.manualCutTotal,'both triples equalized');
var one=known([120,1070,1070,1070,1510,1510,1510,1630],
  [0,730,730,730,1010,1010,1100,1130],'high',3050,200);
assert(one.equalized.length===1&&one.equalized[0].amount===1070&&one.manualCutTotal===90,'one triple equalized');
assert(one.manualPlan[0].seats.join(',')==='5,6,7'&&one.effectiveTotal===3140,'retain the other triple and its amount');
// The first proportional alternative ($800) would make high mode take
// $10 more from some middle seats. $810 still fits all limits.
var clash=[300,1320,1320,1320,1320,1320,4960];
known(clash,[0,710,710,810,810,810,3150],'high',4860,300);
known(clash,[0,810,810,810,810,810,2950],'proportional',4860,300);
// There is also a solution where both modes can drop their volunteers.
known([510,2690,2690,2690,2780],[300,2000,2000,2000,2060],'high',3000,200);
known([510,2690,2690,2690,2780],[310,2000,2000,2000,2050],'proportional',3000,200);
// A small unavoidable reversal on one pair may not move to a new pair.
known([300,300,460,500,550,550,1000],[0,0,60,100,100,100,300]);
known([450,450,500,500,500,550,800],[50,50,100,100,100,150,200]);
var multi=known([410,450,450,1000,1000],[0,0,10,100,200]);
assert(multi.manualPlan.length===2&&multi.manualCutTotal===110,'keep both choices to prevent a common rate reversal');
assert(inversion([410,450,450,1000,1000],multi.rows.map(x=>x.cut))===0,'ordered common rates');
var extra=known([400,610,1000,1000],[0,0,0,100],'old');
assert(extra.manualCutTotal===100&&extra.remainder===10&&extra.finalEffectiveTotal===2910,'do not confuse excess with take');
var tenOver=known([400,610,1000,1000],[0,0,0,100]);
assert(tenOver.singleChip&&!tenOver.exchange&&!tenOver.cutTotal&&tenOver.effectiveTotal===3010,'leave the $610 seat alone');
assert(JSON.stringify(tenOver.manualPlan)==='[{"seats":[3,4],"count":1,"add":100}]','choose either $1,000 bet in person');
assert(computeSide(bets([100,150,2000,2500]),3000,300).finalEffectiveTotal===2950,'retain sub-guarantee chip digits');
assert(computeSide(bets([100,100,1000]),500,300).finalEffectiveTotal===500,'floor equality');
assert(computeSide(bets([500,500,500]),800,300).state==='overflow','floor overflow');
for (const v of [0,-10,0.0000001,123,Infinity,NaN]) {
  assert(computeSide(bets([v,1000,5000]),3000,300,'high').state==='invalid','invalid bet');
}
var fixtures=JSON.parse(readFile('tests/gpt/v2-totals.json'));
assert(fixtures.length===298,'fixture count');
for(const [a,target] of fixtures) {
  for(const mode of ['high','proportional','old']) {
    const r=computeSide(bets(a),3000,300,mode);
    verify(r,3000,300);
    const first=computeSide(bets(a),3000,300,mode,false);
    assert(first.finalEffectiveTotal===target,'strict excess cut '+a+' '+mode);
    assert(r.finalEffectiveTotal===target+(r.relief?r.relief.saved:0),'excess cut '+a+' '+mode);
  }
}
print('✅ v2.7 現場の5卓・少額の分担と見送り・2席と3席以上の境界・有志の全選択・余分なカット298通り × 3方式');

// Independent small oracle: enumerate cuts by seat. Duplicates may only have
// two different cuts, and the difference may not exceed $100. At every total
// keep the true minimum worst reversal, using exact integer cross products.
function oracleTable(a,G,fair) {
  const c=[], result=new Map();
  function enumerate(i,total,gap) {
    if(i===a.length) {
      if(!result.has(total)||result.get(total)>gap)result.set(total,gap);
      return;
    }
    next:for(let cut=0;cut<=a[i]-Math.min(a[i],G);cut+=10) {
      if(!fair&&cut%100>a[i]%100)continue;
      let worst=gap,other=-1;
      for(let j=0;j<i;j++) {
        if(a[j]===a[i]) {
          if(c[j]===cut)continue;
          if(fair||Math.abs(c[j]-cut)>100||(other>=0&&other!==c[j]))continue next;
          other=c[j];
        } else {
          if(c[j]>cut||a[j]-c[j]>a[i]-cut)continue next;
          const diff=c[j]*a[i]-cut*a[j];
          if(fair&&diff>0)continue next;
          worst=Math.max(worst,100*diff/(a[i]*a[j]));
        }
      }
      c[i]=cut;
      enumerate(i+1,total+a[i]-cut,worst);
    }
  }
  enumerate(0,0,0);
  return result;
}
var checked=0,small=[10,60,100,110,150,200,210,250];
function compareAll(a,start) {
  if(a.length>=2) for(const G of [0,100]) {
    const T=a.reduce((s,v)=>s+v,0);
    for(const fair of [false,true]) {
      const table=oracleTable(a,G,fair);
      let best=-1;
      for(let L=0;L<T;L+=10) {
        if(table.has(L))best=L;
        if(!L)continue;
        for(const mode of fair?['fair']:['high','old','proportional']) {
          const r=computeSide(bets(a),L,G,mode,false);
          if(best<0) assert(r.state==='overflow','missed overflow');
          else {
            const gap=inversion(a,finalCuts(r));
            const common=inversion(a,r.rows.map(row=>row.cut));
            const minimum=r.remainderAdjusted?r.minimumRateGap:gap;
            if(r.finalEffectiveTotal!==best||Math.abs(minimum-table.get(best))>1e-8||
               common>table.get(best)+1e-8||Math.abs(gap-(r.rateGap||0))>1e-8||
               (gap>minimum+1e-8&&!(r.manualCutTotal>0&&r.remainderAdjusted))||
               (r.remainderAdjusted&&(mode==='old'||mode==='fair'||new Set(a).size===a.length)))
              throw Error(JSON.stringify({a,L,G,mode,best,gap,truth:table.get(best),r}));
          }
          checked++;
        }
      }
    }
  }
  if(a.length<4)for(let j=start;j<small.length;j++)compareAll(a.concat(small[j]),j);
}
compareAll([],0);
print('✅ 独立全探索 '+checked+'条件で最大残額・最小の率逆転幅・共通と端数の率・保証不能を確認');

// Exercise every choice of volunteer in tables with empty seats, ties,
// and more than one independent group. Shuffle the input records too.
function volunteerChecks(){
  let seed=269857, tables=0, choices=0, multi=0;
  function rnd(n){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return Math.floor(seed*n/4294967296);
  }
  function test(a,L=3000,G=300){
    tables++;
    const original=bets(a).filter(b=>b.amount>0);
    const shuffled=original.slice();
    for(let i=shuffled.length-1;i>0;i--){
      const j=rnd(i+1);
      [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
    }
    for(const mode of ['high','proportional']){
      const r=computeSide(original,L,G,mode),s=computeSide(shuffled,L,G,mode);
      assert(r.state===s.state,'input order changed state');
      if(r.state!=='cut')continue;
      assert(JSON.stringify(r.rows)===JSON.stringify(s.rows.slice().sort((x,y)=>x.seat-y.seat)),'seat order changed common cuts');
      assert(JSON.stringify(r.manualPlan)===JSON.stringify(s.manualPlan),'seat order changed volunteers');
      if(r.manualPlan.length===0)continue;
      verify(r,L,G);
      choices+=r.manualPlan.reduce((count,p)=>count*combinations(p.seats,p.count).length,1);
      if(r.manualPlan.length>1)multi++;
    }
  }
  for(const a of [[460,0,460,550,0,0,0,3000],[400,400,800,1000,1000],
    [410,450,450,1000,1000],[460,460,550,550,800,800,800],Array(8).fill(400),Array(4).fill(1000)])test(a);
  test([300,650,710,810,300,650,710,810],3070);
  for(let k=1;k<8;k++)test(Array(8).fill(1000),8000-100*k);
  for(let t=0;t<32000;t++){
    const pool=[0,0,300,400,410,450,460,500,550,610,800,1000,1200,1500,2000,3000,5000,10000,10*(10+rnd(500))];
    const table=Array.from({length:2+rnd(6)},()=>pool[rnd(pool.length)]);
    const a=Array.from({length:8},()=>rnd(8)?table[rnd(table.length)]:0);
    const settings=[[3000,300],[5000,500],[8000,1000],[10*(50+rnd(890)),100*rnd(8)]];
    test(a,...settings[rnd(settings.length)]);
  }
  assert(tables===32014&&choices>80000&&multi>500,'missing volunteer coverage');
  print('✅ 空席・同額・入力順 '+tables+'条件 × 2方式。有志の組み合わせ '+choices+'通り、複数組 '+multi+'件');
}
volunteerChecks();
