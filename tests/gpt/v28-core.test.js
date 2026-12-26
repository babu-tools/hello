// JavaScriptCore. Compare the live second pass to an independent dollar
// enumeration, including the tables where a better result did not exist.
eval(readFile('tests/gpt/cut-core.test.js').split('// ---- 2. テスト用ヘルパ ----')[0]);
var manual=readFile('tests/gpt/manual-cut.test.js');
eval(['assert','bets','combinations','verify'].map(k=>extractFunction(manual,k)).join('\n'));
const sum=a=>a.reduce((s,v)=>s+v,0), same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function assigned(r){
  return r.rows.map(row=>{
    const p=r.manualPlan.find(g=>g.seats.slice(-g.count).includes(row.seat));
    return row.cut+(p?p.add:0);
  });
}
function compare(a,L,G,m='high'){
  const seats=bets(a).filter(b=>b.amount);
  const first=computeSide(seats,L,G,m,false);
  const r=computeSide(seats,L,G,m);
  if(first.state!=='cut'||first.finalEffectiveTotal===L||m==='old'||m==='fair'){
    assert(same(first,r),'exact plan changed '+a);
    return r;
  }
  verify(r,L,G);
  const prior=assigned(first),now=assigned(r);
  assert(r.finalEffectiveTotal>=first.finalEffectiveTotal,'overcut increased');
  if(r.relief){
    assert(r.relief.saved===r.finalEffectiveTotal-first.finalEffectiveTotal&&r.relief.saved>0,'amount saved');
    const inc=sum(now.map((v,i)=>Math.max(0,v-prior[i])));
    assert(inc===r.relief.raised&&inc<=100,'burden cap');
    assert(r.rows.every((row,i)=>Math.abs(row.cut-first.rows[i].cut)<=100),'red movement');
  }else{
    const {exchange,singleChip,...rest}=r;
    assert(same(rest,first),'unnecessary recalculation');
  }
  const top=Math.max(...a);
  const small=sum(a)-L<100&&sum(prior)>=100&&top-G>=100;
  assert(!!r.singleChip===small,'one-chip boundary');
  if(small){
    const ids=seats.filter(x=>x.amount===top).map(x=>x.seat);
    assert(sum(now)===100&&r.cutTotal===(ids.length===1?100:0),'one top bet only');
    assert(same(r.manualPlan,ids.length>1?[{seats:ids,count:1,add:100}]:[]),'only top bets are candidates');
    assert(r.rows.every(row=>row.amount===top||row.cut===0),'no lower cuts');
  }
  assert(!!r.exchange===(r.finalEffectiveTotal<L&&!small),'offer only when needed');
  if(r.exchange){
    const alt=assigned(r.exchange);
    assert(r.exchange.manualCutTotal<=70,'at most seven $10 extras');
    for(const amount of new Set(seats.map(b=>b.amount))){
      let change=0;
      r.rows.forEach((row,i)=>{
        if(row.amount!==amount)return;
        change+=alt[i]-prior[i];
        assert(alt[i]<=row.cut+100,'exchange shifted more than a chip');
      });
      assert(change<=0,'extra moved to a different group');
    }
  }
  return r;
}
for(const m of ['high','proportional']){
  for(const [a,L,G,indices,saved] of [
    [[400,0,610,0,1000,0,0,1000],3000,300,[5,8],0],
    [[610,1200,1200,2000],5000,500,[4],0],
    [[510,600,750,750,800,800,800],5000,500,[5,6,7],300],
    [[1010,2000,2000,3000],8000,1000,[4],0],
    [[1000,1100,1410,1500,1500,1500],8000,1000,[4,5,6],210]
  ]){
    const r=compare(a,L,G,m);
    assert(r.singleChip&&!r.exchange&&r.finalEffectiveTotal===L-90,'ten over, one chip');
    assert((r.relief?r.relief.saved:0)===saved,'saved '+a);
    if(indices.length>1){
      assert(!r.cutTotal&&r.effectiveTotal===L+10&&same(r.manualPlan,[{seats:indices,count:1,add:100}]),'candidate '+a);
    }else assert(r.rows.find(x=>x.seat===indices[0]).cut===100&&!r.manualCutTotal,'one top bet '+a);
  }
  for(const [L,G,q] of [[5000,500,1000],[8000,1000,1600]]){
    const four=Array(4).fill(q);
    const r=compare([10,...four,q+10],L,G,m);
    assert(r.relief.saved===400&&r.cutTotal===100&&!r.manualCutTotal,'$500 to $100');
    assert(r.singleChip&&!r.exchange,'no exchange preview at $20 over');
    const tied=compare([10,...four,q],L,G,m);
    assert(tied.manualCutTotal===100&&tied.singleChip&&!tied.exchange,'floor seat protected');
    assert(tied.rows[0].effective===10,'$10 untouched');
    const mid=(L+1000)/3;
    const large=compare([mid-20,mid-10,mid+30],L,G,m);
    assert(large.relief.saved===110&&large.finalEffectiveTotal===L,'$1000 over');
    compare([mid-30,mid-10,mid+40],L,G,m);
    compare([10,10,...Array(6).fill(G===500?910:1410)],L,G,m);
  }
  for(const a of [[410,450,450,1000,1000],[460,460,550,3000],Array(8).fill(400)])
    compare(a,3000,300,m);
  const limit=compare([1300,1310,1310,1310,1320,1320,1330],8000,1000,m);
  assert(limit.finalEffectiveTotal===7900&&limit.exchange.finalEffectiveTotal===8000,'tie near the cap');
  const three=compare([410,510,610,1500],3000,300,m);
  assert(three.singleChip&&three.rows[3].cut===100&&three.manualCutTotal===0,'avoid collecting $10 from three lower seats');
  for(const [a,L,G] of [[[],3000,300],[[10,10],10,100],[[10,200],3000,300],[[120,910],125,100]])
    compare(a,L,G,m);
}
for(const mode of ['old','fair'])compare([400,610,1000,1000],3000,300,mode);
const guarded=compare([10,1100,4100,7800],8000,1000);
assert(guarded.exchange.rows[1].cut===0&&guarded.exchange.rows[2].cut<=900,'no transfer of hundreds');

// No high tier in this grid, so we can check the full decision for both
// modes without relying on another implementation of the high-bet policy.
// Enumerate red amounts and subsets directly. No suffix bounds or bit masks.
function oracle(a,L,G,first){
  const old=assigned(first),red=first.rows.map(r=>r.cut);
  const goal=sum(a)-L,common=[],final=[];
  let best=sum(old);
  function visit(i,taken,extra){
    if(taken>=best||best===goal)return;
    if(i===a.length){
      if(taken<goal)return;
      let raised=0,redUp=false,reversed=false;
      for(let u=0;u<a.length;u++){
        raised+=Math.max(0,final[u]-old[u]);
        if(common[u]>red[u])redUp=true;
        for(let v=0;v<u;v++)if(a[v]<a[u]){
          if(common[v]>common[u])return;
          if(a[v]-common[v]>a[u]-common[u])reversed=true;
          const diff=common[v]*a[u]-common[u]*a[v];
          if(diff>red[v]*a[u]-red[u]*a[v]&&diff*50>a[v]*a[u])return;
        }
      }
      if(raised<=100&&(!reversed||(!redUp&&!raised)))best=taken;
      return;
    }
    let end=i+1;
    while(end<a.length&&a[end]===a[i])end++;
    const k=end-i,cap=a[i]-Math.min(a[i],G);
    for(let c=0;c<=cap;c+=10){
      if(c%100>a[i]%100||Math.abs(c-red[i])>100)continue;
      for(let j=i;j<end;j++)common[j]=final[j]=c;
      visit(end,taken+k*c,extra);
      for(let d=10;d<=100&&c+d<=cap;d+=10){
        if(d%100>(a[i]-c)%100)continue;
        for(let n=1;n<=k&&extra+n*d<=100;n++){
          for(let j=i;j<end;j++)final[j]=c+(j>=end-n?d:0);
          visit(end,taken+k*c+n*d,extra+n*d);
        }
      }
    }
  }
  visit(0,0,0);
  return best;
}
// Brute force a separate question: when making change is necessary, can
// an exact plan do better on rate order, burden, or volunteer count?
// Enumerate the dollars refunded per group with no ordering or rate pruning.
function verifyExchange(a,L,G,first,now){
  const before=assigned(first),current=assigned(now);
  const alt=now.exchange,actual=assigned(alt);
  const groups=[];
  for(let i=0;i<a.length;){
    let end=i+1;
    while(end<a.length&&a[i]===a[end])end++;
    const cap=sum(before.slice(i,end)),paid=sum(current.slice(i,end));
    groups.push({i,end,cap,paid});
    i=end;
  }
  function score(red,final){
    let worse=0,raised=0,lines=0,people=0;
    for(const {i,end,cap,paid} of groups){
      const amount=sum(final.slice(i,end));
      if(amount>cap)return null;
      raised+=Math.max(0,amount-paid);
      if(final[end-1]!==red[i])lines++;
    }
    for(let i=0;i<a.length;i++){
      if(final[i]>now.rows[i].cut+100||a[i]-final[i]<Math.min(G,a[i]))return null;
      if(final[i]!==red[i])people++;
      for(let j=0;j<i;j++)if(a[i]>a[j]){
        if(final[i]<final[j]||a[i]-final[i]<a[j]-final[j])return null;
        if(final[i]*a[j]<final[j]*a[i])worse=Math.max(worse,1);
        if(red[i]*a[j]<red[j]*a[i])worse=2;
      }
    }
    return [worse,raised,lines,people];
  }
  const want=score(alt.rows.map(r=>r.cut),actual);
  assert(want&&sum(actual)===sum(a)-L,'invalid change offer '+a);
  const red=[],final=[];
  let valid=0;
  function enumerate(t,left){
    if(t===groups.length){
      if(left!==0)return;
      const rank=score(red,final);
      if(!rank)return;
      valid++;
      for(let i=0;i<rank.length;i++){
        if(rank[i]===want[i])continue;
        assert(rank[i]>want[i],'better change offer '+JSON.stringify({a,L,G,rank,want,red,final}));
        break;
      }
      return;
    }
    const {i,end,cap}=groups[t],count=end-i;
    for(let refund=t===groups.length-1?left:0;refund<=Math.min(left,cap);refund+=10){
      const chips=(cap-refund)/10,common=10*Math.floor(chips/count);
      for(let j=i;j<end;j++){
        red[j]=common;
        final[j]=common+(j>=end-chips%count?10:0);
      }
      enumerate(t+1,left-refund);
    }
  }
  enumerate(0,L-first.finalEffectiveTotal);
  assert(valid>0,'no change plan found '+a);
}
let all=0,checked=0,improved=0,offers=0,oneChip=0;
const pool=[100,110,120,150,170,190,200];
function grid(a,start){
  if(a.length>=2)for(const G of [0,100]){
    const T=sum(a);
    for(let L=Math.max(10,G*a.length);L<T;L+=10){
      const first=computeSide(bets(a),L,G,'high',false);
      const high=compare(a,L,G),prop=compare(a,L,G,'proportional');
      assert(!first.highBetPolicy.affectedSeats.length,'unexpected high tier');
      assert(same(assigned(high),assigned(prop))&&same(high.manualPlan,prop.manualPlan),'unaffected modes differ');
      all++;
      if(first.finalEffectiveTotal===L)continue;
      if(high.singleChip){
        oneChip++;
        assert(high.T-L<100&&high.T-high.finalEffectiveTotal===100&&!high.exchange,'small overage');
        continue;
      }
      checked++;
      const want=oracle(a,L,G,first);
      if(T-high.finalEffectiveTotal!==want)throw Error(JSON.stringify({a,L,G,want,first,high}));
      if(high.relief)improved++;
      if(high.exchange){
        offers++;
        verifyExchange(a,L,G,first,high);
      }
    }
  }
  if(a.length<4)for(let j=start;j<pool.length;j++)grid(a.concat(pool[j]),j);
}
grid([],0);
assert(checked>1000&&improved>500&&offers>1000,'insufficient coverage');
// The seven remaining $8,000 cases in the $10–$10,000 sweep. Verify
// their residuals by enumeration as well as checking the exchange offer.
for(const a of [
  [1300,1310,1310,1310,1320,1320,1330],
  [1390,1400,1400,1400,1400,1400,1410],
  [1390,1800,1800,1800,1800,1800,1810],
  [1900,1910,1910,1910,1920,1920,1930],
  [1990,2000,2000,2000,2000,2000,2010],
  [1990,2400,2400,2400,2400,2400,2410],
  [2500,2510,2510,2510,2520,2520,2530]
]){
  const start=computeSide(bets(a),8000,1000,'high',false),cur=compare(a,8000,1000);
  assert(!start.highBetPolicy.affectedSeats.length&&cur.exchange.finalEffectiveTotal===8000,'exchange needed');
  assert(oracle(a,8000,1000,start)===sum(a)-cur.finalEffectiveTotal,'better ordered cut '+a);
  verifyExchange(a,8000,1000,start,cur);
}
print('✅ v2.9 小額 '+all+'卓 × 2方式、$100を1枚 '+oneChip+'卓、通常の調整の独立全探索 '+checked+'卓、軽減 '+improved+'卓、両替案の独立全探索 '+offers+'卓、別途$8,000卓の7例も照合');
