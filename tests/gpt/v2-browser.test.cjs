// Optional macOS UI tests. Node.js + the installed Chrome, no extra packages.
// Uses only generated file: pages and a fresh profile, never the user's profile.
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
const src=fs.readFileSync(path.resolve(__dirname,'../../baccarat-cut-gpt.html'),'utf8');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'gpt-cut-ui-'));
const browser='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
function run(test,pre='',file='screen'){
  const probe='('+test.toString()+')()';
  const check='<script>try{const report='+probe+';document.getElementById("probe").textContent=JSON.stringify(report)}catch(e){document.getElementById("probe").textContent=JSON.stringify({error:e.message})}</script>';
  // Insert literal source. Dollar signs in the probe are not replacement tokens.
  const html=src.replace('<script>',()=>'<script>'+pre+'</script><script>').replace('</body>',()=>'<pre id="probe" hidden></pre>'+check+'</body>');
  const fn=path.join(tmp,file+'.html');
  fs.writeFileSync(fn,html);
  const proc=spawnSync(browser,['--headless=new','--disable-background-networking','--disable-sync','--disable-extensions',
    '--no-first-run','--no-default-browser-check','--user-data-dir='+path.join(tmp,'profile'),
    '--window-size=1280,920','--dump-dom',pathToFileURL(fn).href],{encoding:'utf8',timeout:35000,maxBuffer:8e6});
  assert.equal(proc.status,0,'Chrome headless failed');
  const text=proc.stdout.match(/<pre id="probe" hidden="">([^<]+)<\/pre>/);
  assert(text,'UI did not return test results');
  const result=JSON.parse(text[1].replaceAll('&amp;','&').replaceAll('&lt;','<').replaceAll('&gt;','>'));
  assert(!result.error,result.error);
  return result;
}
function controls(){
  let count=0;
  const q=selector=>document.querySelector(selector);
  function ok(condition,name){if(!condition)throw Error(name);count++}
  function click(selector){q(selector).click()}
  function change(input,value){input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}))}
  function put(a){click('#clearBtn');a.forEach((v,i)=>change(inputs[i],v))}
  function cell(i){return q('.cut-cell[data-seat="'+i+'"]').textContent}
  function remain(i){return q('.balance-cell[data-seat="'+i+'"]').textContent}
  function preset(){click('#presetChip')}
  function apply(){click('#settingsApply')}
  function unit(k){click('input[name="unit-0"][value="'+k+'"]')}
  function verifyRemainder(extra,lines){
    const dollars=node=>Number(node.textContent.replace(/[^0-9]/g,''));
    const sum=selector=>[...document.querySelectorAll(selector)].reduce((s,n)=>s+dollars(n),0);
    const red=sum('.cut-cell'),blue=sum('.balance-cell');
    ok(red+blue===dollars(q('#inputTotal')),'visible rows balance before additional take');
    ok(['#cutSum','.stat-val.cutnum','.rtable tfoot .cutnum'].every(s=>dollars(q(s))===red),'red row sum in every view');
    ok(['#leftSum','.stat-val.effnum','.rtable tfoot .effnum'].every(s=>dollars(q(s))===blue),'blue row sum in every view');
    ok(!q('#combinedCut')&&!/端数後の残額|端数込みのカット合計|または/.test(q('#calcView').textContent),'no future total or old labels');
    ok(q('#briefTitle').textContent==='端数 '+extra&&q('[data-manual-cut] h3').textContent==='端数 '+extra,'correct additional amount '+extra);
    ok(q('#briefInfo').textContent===lines.join('\n'),'mobile candidates '+lines);
    ok([...document.querySelectorAll('.plan')].map(n=>n.textContent).join('\n')===lines.join('\n'),'detail candidates '+lines);
    ok(!q('[data-choose],[data-pick],.cut-cell button,.balance-cell button,.plan button,[data-manual-cut] button,#brief button'),'no selection controls');
  }
  const corner=q('#hideZone');
  function checkCorner(covered){
    const r=corner.getBoundingClientRect(),s=getComputedStyle(corner);
    ok(r.right===document.documentElement.clientWidth&&r.top===0&&r.width===64&&r.height===64,'fixed corner');
    ok(s.backgroundColor==='rgba(0, 0, 0, 0)'&&!parseFloat(s.borderWidth)&&!corner.textContent,'transparent without a frame');
    ok(corner.getAttribute('aria-label')===(covered?'計算画面を表示':'計算画面を隠す'),'corner announces its action');
    ok(q('.wrap').inert===covered&&q('#coverView').hidden!==covered,'cover and input state');
  }
  const press=k=>click('[data-key="'+k+'"]');
  const keys=seq=>[...seq].forEach(press);
  const screen=value=>ok(!q('#calculator').hidden&&q('#answer').textContent===value,'calculator '+value);
  screen('0');ok(corner.hidden&&q('.wrap').inert,'calculator on launch');
  for(const [seq,value] of [['10=','10'],['7+3+2=','12'],['7+5==','17'],['7+*3=','21'],['1/0=','エラー'],['0.1+0.2=','0.3'],['25*8%=','2'],['200+15%=','230'],['40-25%=','30'],['1234567','1,234,567'],['12..5*2=','25']]){
    press('AC');keys(seq);screen(value);
  }
  press('AC');keys('123');press('Backspace');screen('12');press('sign');screen('−12');
  for(const seq of ['7+3=','20/2=','0.1*100=','12-2=','1/3*30=','2+4==']){
    press('AC');keys(seq);checkCorner(true);click('#coverView');screen('0');
  }
  keys('5*2=');checkCorner(true);corner.click();checkCorner(false);
  put([400,610,1000,1000]);
  // Leave the $610 seat alone. Only the top two candidates can pay the chip.
  verifyRemainder('$100',['席3 or 席4']);
  ok(q('.stat-val.effnum').innerText==='$3,010'&&q('[data-single-chip]').textContent.includes('$10')&&!q('#res').innerText.includes('$2,910'),'show current overage only');
  ok(q('#briefOver').textContent==='超過 $10'&&q('#briefBet').textContent==='ベット $1,000'&&q('[data-manual-cut] .status-label').textContent.includes('$1,000'),'show the bet and the overage separately');
  ok(q('#exchangeToggle').hidden&&q('#exchangeDetail').hidden&&cell(2)==='$0'&&remain(2)==='$610','no exchange on a small amount');
  ok(cell(3)==='$0'&&cell(4)==='$0'&&remain(4)==='$1,000'&&q('#cutSum').textContent==='$0','no automatic allocation');
  click('.cut-cell[data-seat="3"]');click('.plan');ok(cell(3)==='$0'&&cell(4)==='$0','advice is read only');
  corner.click();checkCorner(true);corner.click();checkCorner(false);verifyRemainder('$100',['席3 or 席4']);
  for(const E of [90,20,30,40,50,60,70,80,10]){
    change(inputs[1],600+E);
    verifyRemainder('$100',['席3 or 席4']);
    ok(q('#briefOver').textContent==='超過 $'+E&&q('#exchangeDetail').hidden&&q('#cutSum').textContent==='$0','up to $90 keeps tied candidates '+E);
  }
  change(inputs[1],700);
  ok(!currentResult.singleChip&&!q('#briefBet').textContent&&q('#exchangeToggle').hidden,'exact $100 is ordinary');
  change(inputs[1],710);
  ok(!currentResult.singleChip&&!q('#exchangeToggle').hidden,'$110 over still gets change');
  click('#exchangeToggle');verifyRemainder('$10',['席3 or 席4']);
  change(inputs[1],610);
  ok(!showingExchange&&q('#exchangeToggle').hidden&&q('#briefBet').textContent==='ベット $1,000','switch back to one chip when editing');
  click('[data-mode="old"]');verifyRemainder('$100',['席3 or 席4']);
  ok(q('.caution').innerText.includes('$10')&&q('#exchangeDetail').hidden,'legacy mode unchanged');
  click('[data-mode="high"]');
  put([10,1000,1000,1000]);
  const storedMode=localStorage.getItem('cut_gpt_calcmode');
  verifyRemainder('$100',['席2〜4のうち1席']);
  ok(q('#exchangeToggle').hidden&&q('#exchangeDetail').hidden&&remain(1)==='$10','protected $10 and no exchange');
  put(Array(7).fill(430));verifyRemainder('$10',['席1〜7のうち1席']);
  ok(q('#briefBet').textContent==='ベット $430'&&!q('[data-single-chip]')&&q('#exchangeDetail').hidden,'exact $10 remains a human choice');
  put([110,1000,1000,1000]);verifyRemainder('$200',['席2〜4から2席、各$100']);
  ok(!q('#exchangeToggle').hidden&&q('#exchangeDetail').textContent.includes('$90'),'show actual savings only');
  click('#exchangeDetail');verifyRemainder('$20',['席2〜4から2席、各$10']);
  ok(q('#exchangeDetail').getAttribute('aria-pressed')==='true'&&q('#resultHeading').textContent.includes('両替案'),'temporary proposal identified');
  ok(q('#leftSum').textContent==='$3,020'&&cell(1)==='$0'&&remain(1)==='$110'&&remain(2)==='$970','guarantee and pending total');
  ok(localStorage.getItem('cut_gpt_calcmode')===storedMode&&calcMode==='high','does not persist the preview');
  click('#exchangeToggle');verifyRemainder('$200',['席2〜4から2席、各$100']);
  click('#exchangeDetail');click('[data-mode="fair"]');
  ok(!showingExchange&&q('#exchangeToggle').hidden&&q('#cutSum').textContent==='$120','fair remains the independent all-equal mode');
  click('[data-mode="latest"]');click('#exchangeDetail');
  change(inputs[0],11);
  ok(!showingExchange&&q('#exchangeDetail').hidden&&q('#exchangeToggle').hidden&&!q('.stat-val'),'reject stale exchange on invalid edit');
  change(inputs[0],110);click('#exchangeDetail');click('#clearBtn');
  ok(!showingExchange&&q('#exchangeToggle').hidden&&!q('#exchangeToggle').textContent,'clear stale offer');
  click('[data-mode="high"]');put([10,1000,1000,1010]);
  ok(cell(4)==='$100'&&q('#exchangeDetail').hidden&&q('[data-relief]').textContent.includes('残ります'),'refund-only exception with a retained amount crossing');
  ok(q('#briefInfo').textContent.includes('$1,010')&&q('#briefInfo').textContent.includes('$20')&&!q('#briefBet').textContent,'unique top bet and no stale tie');
  put([10,1000,1000,1240]);
  click('#exchangeDetail');verifyRemainder('$10',['席2 or 席3']);
  ok(cell(4)==='$100'&&cell(2)==='$70'&&q('#leftSum').textContent==='$3,010','exchange and its volunteer are separate');
  click('[data-mode="high"]');
  ok(!showingExchange&&cell(2)==='$100','same mode restores original');
  put([110,1100,1900,0]);click('#exchangeDetail');
  ok(showingExchange,'preview enabled');inputs[2].focus();
  ok(!showingExchange&&editing===2,'editing returns to the normal plan');click('#finishEntry');
  put([250,600,600,600,600,600]);
  verifyRemainder('$300',['席2〜6から3席、各$100']);
  ok(q('#exchangeDetail').textContent.includes('端数なし')&&q('#exchangeDetail').textContent.includes('計$50減'),'large combined extras flag the volunteer-free alternative');
  click('#exchangeDetail');
  ok(showingExchange&&q('#cutSum').textContent==='$250'&&!q('.plan'),'check volunteer-free exchange');
  put([410,510,610,1500]);
  ok(cell(4)==='$100'&&!q('.plan')&&q('#exchangeDetail').hidden,'a single top bet pays instead of three volunteers');
  put([410,0,510,1500,0,0,0,610]);
  ok(cell(4)==='$100'&&remain(1)==='$410'&&remain(3)==='$510'&&remain(8)==='$610','leave sparse smaller bets alone');
  put([460,0,460,550,0,0,0,3000]);
  verifyRemainder('$40',['席1 or 席3']);
  ok(cell(1)==='$60'&&cell(3)==='$60'&&cell(2)==='—','common cut, skipping an empty seat');
  ok(cell(4)==='$110'&&cell(8)==='$1,200'&&remain(1)==='$400'&&remain(3)==='$400','base amounts');
  const red=getComputedStyle(q('.cut-head')).color;
  ok([1,3,4,8].every(i=>getComputedStyle(q('.cut-cell[data-seat="'+i+'"]')).color===red),'first cuts are red');
  ok(q('#cutCaption').textContent==='共通カット計'&&q('#leftCaption').textContent==='端数前の残額','same stage for both sums');
  ok(q('#cutSum').textContent==='$1,430'&&!q('#res').textContent.includes('$1,470')&&q('#leftSum').textContent==='$3,040','base only');
  ok(q('#res .hint').innerText.includes('有志')&&!q('#res .caution'),'volunteer rate alone is not a common-cut warning');
  ok(q('.stat-val.cutnum').textContent==='$1,430'&&q('.stat-val.effnum').textContent==='$3,040','detail stats');
  ok(q('.policy-note li b').textContent==='$100 多く残る','two $460 base cuts differ from proportional by $50 each');
  click('.detail summary');click('.seat-cell');
  ok(q('.rtable.show-rate tbody tr .rate-col').innerText==='13.0%'&&q('.detail summary').innerText.includes('端数を取る前'),'base percentage before extras');
  ok(q('.rtable tfoot .cutnum').innerText==='$1,430'&&q('.rtable tfoot .effnum').innerText==='$3,040','base row totals');
  click('.seat-cell');
  change(inputs[7],2500);verifyRemainder('$30',['席1 or 席3']);
  ok(cell(1)==='$20'&&cell(3)==='$20'&&q('#cutSum').textContent==='$940'&&q('#leftSum').textContent==='$3,030','changed bet recomputes common cuts');
  put([400,400,800,1000,1000]);
  verifyRemainder('$100',['席1 or 席2']);
  ok([1,2,3,4,5].every((i,j)=>cell(i)===['$0','$0','$100','$200','$200'][j]),'only the candidates change');
  click('[data-mode="latest"]');verifyRemainder('$100',['席1 or 席2']);
  click('[data-mode="high"]');
  put([460,460,550,550,800,800,800]);
  ok(!q('.plan')&&cell(1)==='$110'&&cell(3)==='$150'&&cell(5)==='$300','no new common reversal for a three-group split');
  put([400,400,460,460,460,550,1500]);
  ok(!q('.plan')&&cell(7)==='$900'&&q('#leftSum').textContent==='$3,000','small extra cannot force a large change on another seat');
  ok([1,2,3,4,5,6].every((s,i)=>cell(s)===['$0','$0','$60','$60','$60','$150'][i]),'keep other red amounts when the change is too large');
  function fieldTable(a,c){
    const fmt=n=>'$'+n.toLocaleString('en-US');
    ok(!q('.plan,[data-manual-cut]')&&q('#brief').dataset.state==='ready','red only '+a);
    ok(c.every((d,i)=>cell(i+1)===fmt(d)&&remain(i+1)===fmt(a[i]-d)),'red/blue rows '+a);
    ok(q('#cutSum').textContent===fmt(c.reduce((s,n)=>s+n,0))&&q('#leftSum').textContent==='$3,000','total '+a);
    ok(q('#briefTitle').textContent===c.filter(Boolean).length+'席をカット','number of seats '+a);
  }
  for(const [a,c] of [
    [[400,700,700,700,1500],[0,200,200,200,400]],
    [[400,700,700,700,1800],[100,200,200,200,600]],
    [[400,600,600,600,1800],[100,100,100,100,600]],
    [[400,600,600,600,2000],[100,100,100,100,800]],
    [[1300,1600,1600,2000],[600,900,900,1100]]
  ]){
    put(a);fieldTable(a,c);
    click('[data-mode="latest"]');fieldTable(a,c);
    click('[data-mode="high"]');fieldTable(a,c);
  }
  click('[data-mode="old"]');verifyRemainder('$100',['席2 or 席3']);
  ok(cell(2)==='$800'&&cell(3)==='$800'&&cell(4)==='$1,200','old pair unchanged');
  click('[data-mode="fair"]');ok(cell(2)==='$860'&&cell(4)==='$1,090'&&!q('.plan'),'fair pair unchanged');
  click('[data-mode="high"]');put([400,600,600,600,1800]);
  ok(q('[data-equal-cut]').textContent.includes('$400の席は$100です。')&&
    q('[data-equal-cut]').textContent.includes('$600の席より8.33ポイント'),'shared cut explanation');
  change(inputs[4],1790);fieldTable([400,600,600,600,1790],[0,100,100,100,690]);
  ok(q('[data-equal-cut]').textContent==='$600の3席は各$100にそろえました。','keep the middle explanation only below quota');
  change(inputs[4],1800);fieldTable([400,600,600,600,1800],[100,100,100,100,600]);
  put([600,0,1800,0,600,400,0,600]);
  ok(cell(2)==='—'&&cell(3)==='$600'&&cell(6)==='$100'&&cell(8)==='$100'&&
    q('#leftSum').textContent==='$3,000'&&!q('.plan'),'shared cut follows amount through empty seats');
  put([400,600,600,600,1300]);
  function checkMiddle(){
    ok(!q('.plan,[data-manual-cut],#res .caution')&&q('#brief').dataset.state==='ready'&&q('#briefTitle').textContent==='4席をカット','no volunteer or warning for equalized bets');
    ok([1,2,3,4,5].map(cell).join('/')==='$0/$100/$100/$100/$200','equal middle red cuts');
    ok([1,2,3,4,5].map(remain).join('/')==='$400/$500/$500/$500/$1,100','equal middle blue balances');
    ok(q('#cutSum').textContent==='$500'&&q('#leftSum').textContent==='$3,000','equalized common sums');
    const info=q('[data-equal-cut]').textContent;
    ok(info.includes('$600の3席は各$100')&&info.includes('$1,300の席より1.28ポイント'),'rate difference explained in detail');
  }
  checkMiddle();
  click('[data-mode="latest"]');checkMiddle();
  click('[data-mode="old"]');verifyRemainder('$200',['席2〜4から2席、各$100']);
  ok(!q('[data-equal-cut]'),'old method clears middle explanation');
  click('[data-mode="fair"]');
  ok(!q('[data-equal-cut]')&&cell(2)==='$80'&&cell(5)==='$210','ordered rates in $10 mode');
  click('[data-mode="high"]');checkMiddle();
  change(inputs[4],1200);verifyRemainder('$200',['席2〜4から2席、各$100']);
  ok(!q('[data-equal-cut]')&&q('#leftSum').textContent==='$3,200','editing can restore a split');
  change(inputs[4],1300);checkMiddle();
  put([300,450,450,450,550,1000,1000]);
  verifyRemainder('$100',['席6 or 席7']);
  ok(q('#cutSum').textContent==='$1,100'&&q('#leftSum').textContent==='$3,100'&&q('[data-equal-cut]').textContent.includes('1.21ポイント'),'only the unresolved volunteer group remains');
  put([410,450,450,1000,1000]);
  function checkBoth(){
    verifyRemainder('$110',['席2 or 席3　$10','席4 or 席5　$100']);
    ok(cell(2)==='$0'&&cell(3)==='$0'&&cell(4)==='$100'&&cell(5)==='$100','two groups, no assigned extras');
    ok(q('#cutSum').textContent==='$200'&&q('#leftSum').textContent==='$3,110','two groups balanced');
  }
  checkBoth();change(inputs[0],410);checkBoth();
  click('.seat-num[data-seat="2"]');click('#undoBtn');checkBoth();
  click('#clearBtn');ok(!q('.plan')&&q('#brief').dataset.state==='idle'&&cell(2)==='—','clear removes instructions');click('#undoBtn');checkBoth();
  preset();apply();checkBoth();
  preset();unit(100);apply();checkBoth();ok(inputs[0].value==='4.1','scale only');
  click('.seat-num[data-seat="3"]');preset();unit(1);apply();click('#undoBtn');checkBoth();
  ok(inputs[2].value==='450','undo across scale');
  change(inputs[0],420);verifyRemainder('$100',['席4 or 席5']);
  change(inputs[0],410);checkBoth();
  change(inputs[1],453);ok(!q('.plan')&&q('#brief').dataset.state==='error'&&cell(4)==='—'&&!q('#combinedCut'),'invalid input clears previous plan');
  put([1000,1000,1000,1000]);verifyRemainder('$200',['席1〜4から2席、各$100']);
  ok([1,2,3,4].every(i=>cell(i)==='$200'&&remain(i)==='$800'),'four equal seats');
  put([1000,0,1000,0,1000,0,0,1000]);verifyRemainder('$200',['席1・3・5・8から2席、各$100']);
  // Different groups can be interleaved in the seat list. Keep each pair
  // and its additional amount together instead of suggesting an entire range.
  preset();change(q('#limit-0'),3070);apply();
  put([300,650,710,810,300,650,710,810]);
  verifyRemainder('$150',['席2 or 席6　$50','席3 or 席7　$10','席4 or 席8　$90']);
  ok([1,2,3,4].every((n,i)=>cell(n)===['$0','$250','$300','$310'][i]&&cell(n)===cell(n+4)),'three independent pairs');
  ok(q('#cutSum').textContent==='$1,720'&&q('#leftSum').textContent==='$3,220','three groups are still pending');
  preset();change(q('#limit-0'),3000);apply();
  put(Array(8).fill(400));verifyRemainder('$200',['席1〜8から2席、各$100']);
  ok(inputs.every((f,i)=>cell(i+1)==='$0'&&remain(i+1)==='$400'),'no common cut');
  click('.seat-num[data-seat="3"]');ok(!q('.plan')&&q('#briefTitle').textContent==='カット不要','no extra left');click('#undoBtn');
  verifyRemainder('$200',['席1〜8から2席、各$100']);
  click('#clearBtn');click('[data-mode="fair"]');click('#undoBtn');
  ok(!q('.plan')&&cell(3)==='$30'&&cell(7)==='$30','undo recalculates in current mode');
  click('[data-mode="high"]');preset();change(q('#limit-0'),3300);apply();
  ok(!q('.plan')&&cell(7)==='$0'&&q('#cutCaption').textContent==='カット合計','limit change removes instructions');
  preset();change(q('#limit-0'),3000);apply();
  inputs[0].focus();ok(inputs[0].selectionStart===0&&inputs[0].selectionEnd===3,'select entire bet for replacement');
  click('#skipSeat');ok(document.activeElement===inputs[2]&&inputs[1].value==='400','skip a filled seat without erasing it');
  click('#previousSeat');ok(document.activeElement===inputs[1],'previous seat');
  click('#nextSeat');ok(document.activeElement===inputs[2],'next seat');
  inputs[7].focus();ok(q('#skipSeat').disabled&&q('#nextSeat').disabled,'no wrap at seat 8');
  inputs[7].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));ok(editing===-1,'finish on Enter');
  put([8000,1000,500,300]);ok(cell(1)==='$6,100'&&cell(2)==='$500'&&remain(2)==='$500','high result');
  ok(q('.policy-note').innerText.includes('$200 多く残る'),'actual difference');
  click('[data-mode="latest"]');ok(cell(1)==='$5,900'&&cell(2)==='$700','compare proportional');
  click('[data-mode="old"]');put([410,500,3000]);ok(cell(1)==='$10'&&cell(2)==='$100'&&cell(3)==='$800','legacy order');
  put(Array(8).fill(400));verifyRemainder('$200',['席1〜8から2席、各$100']);
  ok(q('.stat-val.cutnum').innerText==='$0'&&q('.stat-val.effnum').innerText==='$3,200','legacy base only');
  click('[data-mode="fair"]');ok(!q('.plan')&&cell(1)==='$30'&&q('.stat-val.effnum').innerText==='$2,960','ten unit equal');
  click('[data-mode="high"]');put([300,700,700,700,800]);ok(!q('#res').innerText.includes('1.79'),'no projected percentage');
  verifyRemainder('$100',['席2〜4のうち1席']);
  ok(q('#res .hint').innerText.includes('端数を取ると')&&!q('#res .hint').innerText.includes('席3'),'rate gap is for the group after adjustment');
  put([500,510,600,610,610,1200]);ok(q('.stat-val.effnum').innerText==='$3,000'&&cell(6)==='$700','no overcut');
  click('.seat-num[data-seat="3"]');ok(inputs[2].value==='','seat clear');click('#undoBtn');ok(inputs[2].value==='600','undo seat');
  click('#clearBtn');ok(q('#inputTotal').innerText==='$0','clear');click('#undoBtn');ok(q('#inputTotal').innerText==='$4,030','undo');
  put([0,1000,5000]);ok(cell(1)==='—'&&cell(2)==='$400','zero ignored');
  for(const v of ['0.0000001','1e-7','-10','1001','1,23','1.01','NaN','1e3','0.000000000000000000000001','99999999999999999999']){
    change(inputs[0],v);
    ok(q('#errors').innerText&&cell(2)==='—'&&!q('.stat-val'),'invalid '+v);
  }
  put(['１，０００',460,3000]);ok(q('#inputTotal').innerText==='$4,460','full width');
  const saved=localStorage.getItem('cut_gpt_settings_v2');
  preset();change(q('#guar-0'),'');apply();
  ok(q('#settingsError').innerText&&q('#guar-0').classList.contains('bad'),'blank rejected');
  change(q('#guar-0'),250);apply();ok(!q('#settingsView').hidden&&localStorage.getItem('cut_gpt_settings_v2')===saved,'invalid not persisted');
  change(q('#guar-0'),700);click('#helpBtn');
  ok(q('#guaranteeDisplay').innerText==='$300'&&localStorage.getItem('cut_gpt_settings_v2')===saved,'cancel');
  preset();ok(q('#guar-0').value==='300','draft discarded');unit(100);apply();
  ok(inputs.map(i=>i.value).slice(0,3).join('/')==='10/4.6/30'&&q('#inputTotal').innerText==='$4,460','to x100');
  change(inputs[1],'4.61');ok(q('#errors').innerText,'x100 bad precision');
  preset();unit(1);apply();ok(q('#settingsError').innerText&&inputs[1].value==='4.61','unit change with bad data');
  click('#settingsCancel');change(inputs[1],'4.60');click('#clearBtn');preset();unit(1);apply();click('#undoBtn');
  ok(inputs[1].value==='460'&&q('#inputTotal').innerText==='$4,460','undo across unit change');
  change(inputs[1],'461');click('.seat-num[data-seat="2"]');preset();unit(100);apply();click('#undoBtn');
  ok(inputs[1].value==='4.61'&&q('#errors').innerText&&!q('.stats'),'undo invalid dollar amount as scaled input');
  click('.seat-num[data-seat="2"]');preset();unit(1);apply();click('#undoBtn');
  ok(inputs[1].value==='461'&&q('#errors').innerText&&!q('.stats'),'undo invalid scaled amount as dollars');
  change(inputs[1],460);
  preset();change(q('#guar-0'),0);change(q('#limit-1'),5011);apply();
  ok(q('#settingsError').innerText&&q('#limit-1').classList.contains('bad'),'inactive row checked');
  change(q('#limit-1'),5000);apply();ok(q('#guaranteeDisplay').innerText==='$0','explicit zero allowed');
  preset();change(q('#guar-0'),700);change(q('#limit-0'),1000);apply();
  ok(q('.status.error')&&cell(3)==='—'&&!q('.stats'),'cannot guarantee');
  preset();change(q('#guar-0'),300);change(q('#limit-0'),3000);click('.preset-pick[data-idx="1"]');apply();
  ok(q('#limitDisplay').innerText==='$5,000'&&q('#guaranteeDisplay').innerText==='$500','selected B');
  click('[data-mode="fair"]');preset();change(q('#guar-1'),700);click('#settingsCancel');
  ok(q('#guaranteeDisplay').innerText==='$500','discard pending edit');
  return {count};
}
const ui=run(controls);
const reload=run(()=>[activeIdx,calcMode,el('guaranteeDisplay').textContent,el('limitDisplay').textContent,el('inputTotal').textContent]);
assert.deepEqual(reload,[1,'fair','$500','$5,000','$0']);
const legacy=JSON.stringify([300,500,500,1000].map((guar,i)=>({guar,limit:[3000,5000,5000,8000][i],scale:i===2?100:1})));
const init="localStorage.removeItem('cut_gpt_settings_v2');localStorage.setItem('cut_gpt_active','2');localStorage.setItem('cut_gpt_presets','"+legacy+"');";
const migrated=run(()=>[activeIdx,currentBetScale,reviewSettings],init);
assert.deepEqual(migrated,[2,100,false]);
const invalid=run(()=>[reviewSettings,el('errors').textContent.length>0,!!document.querySelector('.stat-val')],init.replace('"guar":300','"guar":250'));
assert.deepEqual(invalid,[true,true,false]);
console.log('✅ Chrome '+ui.count+'操作条件、再読込、旧設定引継ぎ、不正な設定で計算を止めることを確認');
