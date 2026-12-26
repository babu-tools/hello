// Node and macOS Chrome only. A new profile, the local app, no server.
// Dispatch screen-coordinate touches and text input, including changes to
// the available height to approximate an open on-screen keyboard.
'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),cp=require('node:child_process'),{pathToFileURL}=require('node:url'), assert=require('node:assert/strict');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'gpt-ux-touch-'));
const browser=cp.spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-sync','--disable-background-networking','--user-data-dir='+tmp,'--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const jobs=new Map();let pending='',seq=0,sess;
browser.stdio[4].setEncoding('utf8');browser.stdio[4].on('data',chunk=>{pending+=chunk;while(pending.includes('\u0000')){let idx=pending.indexOf('\u0000'),obj=JSON.parse(pending.slice(0,idx));pending=pending.slice(idx+1);if(jobs.has(obj.id)){let {resolve,reject}=jobs.get(obj.id);jobs.delete(obj.id);if(obj.error)reject(Error(obj.error.message));else resolve(obj.result)}}});
const timeout=setTimeout(()=>{browser.kill();console.error('Timeout');process.exit(1)},90000);
function call(method,params={},sessionId=sess){const id=++seq;return new Promise((resolve,reject)=>{jobs.set(id,{resolve,reject});browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\u0000')})}
async function js(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||'test error');return r.result.value}
const delay=ms=>new Promise(done=>setTimeout(done,ms));
let touches=0;
async function tap(sel){
 const p=await js('(()=>{let e=document.querySelector('+JSON.stringify(sel)+');if(!e)return null;const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const t=document.elementFromPoint(x,y);return {x,y,good:t===e||e.contains(t),active:e.disabled}})()');
 assert(p&&p.good&&!p.active,sel+' '+JSON.stringify(p));
 await tapPoint(p.x,p.y);
}
async function tapPoint(x,y){
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,radiusX:4,radiusY:4}]});
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});touches++;await delay(36)
}
async function viewport(width,height){
 await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true});
 await delay(55);
}
async function page(name){
 await call('Page.navigate',{url:pathToFileURL(path.resolve(__dirname,'../..',name)).href});
 for(let attempt=0;attempt<60;attempt++){
   await delay(100);
   if(await js('document.readyState==="complete"&&!!document.getElementById("hideZone")'))return;
 }
 throw Error('Test page failed to load');
}
(async()=>{
 const {targetId}=await call('Target.createTarget',{url:'about:blank'});
 sess=(await call('Target.attachToTarget',{targetId,flatten:true})).sessionId;
 await call('Page.enable');
 await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
 const amount=n=>'input[data-bet][data-seat="'+n+'"]';
 const erase=n=>'.seat-num[data-seat="'+n+'"]';
 const cut=n=>'.cut-cell[data-seat="'+n+'"]';
 const mode=m=>'[data-mode="'+m+'"]';
 const read=()=>js('inputs.map(f=>f.value)');
 const data=expr=>js('JSON.stringify('+expr+')').then(JSON.parse);
 // Tap a physical point twice. Testing the button's center alone misses
 // a shifted target and overlap with the rightmost calculation mode.
 async function coverRoundTrip(right,down,top=0){
   const before=await data('[currentView,inputs.map(f=>f.value),calcMode,showingExchange,calcView.classList.contains("show-detail")]');
   const w=await js('innerWidth');
   for(const covered of [true,false]){
     assert(await js(`(()=>{
       const zone=el('hideZone'),r=zone.getBoundingClientRect(),s=getComputedStyle(zone);
       const collides=b=>b.width>0&&b.height>0&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top;
       return r.top===0&&r.right===innerWidth&&r.left===innerWidth-64&&r.bottom===64+${top}&&
         !parseFloat(s.borderWidth)&&s.backgroundColor==='rgba(0, 0, 0, 0)'&&
         [1,32,63].every(x=>[1,32,63].every(y=>document.elementFromPoint(innerWidth-x,${top}+y)===zone))&&
         ![...document.querySelectorAll('#helpBtn,[data-mode],#presetChip')].some(b=>collides(b.getBoundingClientRect()));
     })()`),'transparent corner and adjacent controls at '+w);
     await tapPoint(w-right,top+down);
     assert.deepEqual(await data('[!el("coverView").hidden,wrap.inert,document.body.classList.contains("covered")]'),
       [covered,covered,covered],'toggle using the same corner at '+w);
     if(covered)assert(await js('editing===-1&&document.elementFromPoint(50,100)===el("coverView")'),'white cover blocks input');
   }
   assert.deepEqual(await data('[currentView,inputs.map(f=>f.value),calcMode,showingExchange,calcView.classList.contains("show-detail")]'),before,'return to previous view');
 }
 async function advice(title,lines){
   const sums=await js(`(()=>{
     const amount=e=>Number(e.textContent.replace(/[^0-9]/g,''));
     const sum=cls=>Array.from(document.querySelectorAll(cls)).reduce((s,n)=>s+amount(n),0);
     const cut=sum('.cut-cell'),left=sum('.balance-cell');
     return cut===amount(el('cutSum'))&&left===amount(el('leftSum'))&&cut+left===amount(el('inputTotal'))&&
       el('leftCaption').textContent==='端数前の残額'&&!el('combinedCut');
   })()`);
   assert(sums,'the pending amount is not subtracted from the visible balances');
   assert.deepEqual(await data(`[el('briefTitle').textContent,el('briefInfo').textContent,
     !!document.querySelector('[data-pick],[data-choose],.cut-cell button,.plan button,#brief button'),
     ['briefTitle','briefInfo'].every(id=>{
       const n=el(id),r=n.getBoundingClientRect();
       return r.width>0&&r.height>0&&r.y>=0&&n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
     })]`),[title,lines,false,true],'readable static advice');
 }
 async function focused(n){
   assert.deepEqual(await data('[editing,document.activeElement.dataset.seat]'),[n-1,String(n)],'focus seat '+n);
   assert(await js(`(()=>{
     const f=inputs[editing],r=f.getBoundingClientRect(),edge=el('seats').getBoundingClientRect();
     return f.closest('tr').classList.contains('current')&&document.querySelectorAll('#inputTable tr.current').length===1&&
       r.top>=edge.top+el('inputTable').tHead.getBoundingClientRect().height-.75&&r.bottom<=edge.bottom+.75;
   })()`),'focused row is visible and marked '+n);
 }
 async function type(text){
   await call('Input.insertText',{text:String(text)});
   await delay(18);
 }
 async function put(a){
   await js('inputs.forEach((f,i)=>f.value='+JSON.stringify(a)+'[i]||"");setUndo(null);calculate()');
   await delay(25);
 }
 // When the keyboard leaves less than eight rows of space a short vertical
 // swipe must reach the rest, with the same column alignment and seat order.
 async function swipe(down){
   const box=await js('(()=>{const r=el("seats").getBoundingClientRect();return [r.right-24, r.top+r.height/2]})()');
   const point=t=>({x:box[0],y:box[1]+(down?1:-1)*(54-t*108)});
   await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(0)]});
   for(let n=1;n<=10;n++){
     await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(n/10)]});
     await delay(16);
   }
   await delay(100);
   await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await delay(140);
 }
 async function layoutCheck(minVisible=8){
   const result=await js(`(()=>{
     const visible=e=>{const r=e.getBoundingClientRect(),q=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return e===q||e.contains(q)};
     const edge=el('seats').getBoundingClientRect();
     const inside=e=>{const rect=e.getBoundingClientRect();return rect.top>=edge.top+el('inputTable').tHead.getBoundingClientRect().height-.75&&rect.bottom<=edge.bottom+.75;};
     const seats=inputs.filter(e=>inside(e)&&visible(e)).length;
     const rows=inputs.map(f=>f.closest('tr'));
     const order=rows.every((r,i)=>{
       const b=r.querySelector('.seat-num');
       const rect=inputs[i].getBoundingClientRect();
       return b.textContent===String(i+1)&&b.dataset.seat===String(i+1)&&
        (!i||r.getBoundingClientRect().top>=rows[i-1].getBoundingClientRect().bottom-.5)&&
        [...r.cells].every((c,j)=>Math.abs(c.getBoundingClientRect().left-rows[0].cells[j].getBoundingClientRect().left)<1)&&
        rect.height>=(calcView.classList.contains('tiny-entry')?32:44)&&(!inside(b)||visible(b));
     });
     const modes=Array.from(document.querySelectorAll('[data-mode]')).filter(visible).length;
     const cut=!document.querySelector('[data-choose],[data-pick],.cut-cell button,.plan button')&&
       (!currentResult?.manualCutTotal||['briefTitle','briefInfo'].every(id=>visible(el(id))));
     const clipped=[...document.querySelectorAll('#calcView button,#inputTable td,#inputHeading,.input-actions,.toolbar,.input-foot,#brief,#briefTitle,#briefInfo,#briefOver,#briefBet,.sums b,#editingUnit')].filter(e=>e.offsetWidth&&e.scrollWidth>e.clientWidth+2).map(e=>e.id||e.className);
     return {seats,modes,cut,clipped,order};
   })()`);
   if(result.seats<minVisible){
     const sizes=await js('[innerWidth,innerHeight,...["brief","seats","inputTable","entryBar"].map(id=>el(id).clientHeight),el("inputTable").tHead.getBoundingClientRect().height,inputs[0].offsetHeight]');
     assert.fail('visible seats '+JSON.stringify({result,sizes}));
   }
   assert.deepEqual(result,{seats:result.seats,modes:4,cut:true,clipped:[],order:true},JSON.stringify(result));
 }
 await viewport(390,844);
 await page('baccarat-cut-gpt.html');
 const keys=async seq=>{for(const key of seq)await tap('[data-key="'+key+'"]')};
 const desk=async value=>assert.deepEqual(await data('[calculator.hidden,cover.hidden,hideZone.hidden,wrap.inert,el("answer").textContent]'),[false,true,true,true,value]);
 const white=async()=>assert.deepEqual(await data('[calculator.hidden,cover.hidden,hideZone.hidden,wrap.inert]'),[true,false,false,true]);
 await desk('0');await tapPoint(386,4);await desk('0');
 const digitY=()=>js(`document.querySelector('[data-key="5"]').getBoundingClientRect().top`);
 const startY=await digitY();
 await keys('999999999999');await desk('999,999,999,999');assert.equal(await digitY(),startY);
 await tap('[data-key="AC"]');
 await keys('10=');await desk('10');await tap('[data-key="AC"]');
 await keys('7+3=');await white();
 await tapPoint(120,100);await desk('0');
 await keys('20/2=');await white();await tap('#hideZone');
 await put([400,610,1000,1000]);await advice('端数 $100','席3 or 席4');
 await tap('#hideZone');await white();await tapPoint(195,770);await desk('0');
 await keys('5*2=');await white();await tapPoint(386,6);
 await advice('端数 $100','席3 or 席4');await put([]);
 await coverRoundTrip(3,3);
 await tap('#helpBtn');await js('scrollTo(0,280)');await delay(40);
 await coverRoundTrip(62,62);await js('scrollTo(0,0)');await delay(40);await tap('#helpBtn');
 await tap('#presetChip');await js('el("limit-0").value="5500"');
 await coverRoundTrip(5,60);
 assert.equal(await js('el("limit-0").value'),'5500','table settings draft survives hiding');
 await tap('#helpBtn');
 await tap(amount(1));await viewport(390,430);await focused(1);await layoutCheck();
 await type(460);await tap('#skipSeat');await focused(3);await type(550);
 assert.equal((await read())[1],'','seat 2 unfilled');
 await tap('#nextSeat');await focused(4);await type(3000);
 await tap('#skipSeat');await focused(6);await tap('#skipSeat');await focused(8);await type(400);
 await tap(amount(2));await focused(2);await type(460);await layoutCheck();
 assert.deepEqual(await read(),['460','460','550','3000','','','','400']);
 await tap(amount(4));await focused(4);await type(2200);
 assert.equal((await read())[3],'2200','replace, not append');
 await tap('#previousSeat');await focused(3);await tap('#skipSeat');await focused(5);
 assert.equal((await read())[3],'2200','jump over existing seat');
 await tap(amount(1));await type(460);await tap(erase(8));await focused(1);
 assert.equal((await read())[7],'','direct clear');
 await tap('#entryUndo');await focused(1);assert.equal((await read())[7],'400','undo while typing');
 await tap(erase(8));await tap(amount(4));await type(3000);
 const positions=()=>js('inputs.map(f=>Math.round(f.getBoundingClientRect().top))');
 const withExtra=await positions();
 await advice('端数 $40','席1 or 席2');
 await tap(mode('fair'));await focused(4);assert.equal(await js('calcMode'),'fair');
 assert.deepEqual(await positions(),withExtra,'one-line hint does not displace input rows');
 await tap(mode('high'));await focused(4);assert.equal(await js('calcMode'),'high');
 assert.deepEqual(await positions(),withExtra,'return to base plus extra');
 await tap('#finishEntry');await viewport(390,844);
 assert.deepEqual(await data('inputs.slice(0,4).map(f=>f.closest("tr").children[2].textContent)'),['$60','$60','$110','$1,200']);
 const pair=()=>advice('端数 $40','席1 or 席2');
 await pair();await tap(cut(2));await tap('#briefInfo');await pair();
 assert.deepEqual(await data('currentResult.rows.map(r=>r.cut)'),[60,60,110,1200]);
 await tap('#resultJump');await tap('#editJump');await tap(erase(1));await tap('#undoBtn');
 await pair();
 await coverRoundTrip(61,5);await pair();
 await tap('#clearBtn');await tap('#undoBtn');await pair();
 await tap('#clearBtn');await tap(amount(1));await viewport(390,430);
 for(let i=1;i<=8;i++){
   await focused(i);await type(400);if(i<8)await tap('#nextSeat');
 }
 await tap('#finishEntry');await viewport(390,844);await layoutCheck();
 const eight=()=>advice('端数 $200','席1〜8から2席、各$100');
 await eight();await tap(cut(3));await tap(cut(7));await eight();
 assert.deepEqual(await data('[!!el("combinedCut"),el("cutSum").textContent,el("leftSum").textContent]'),[false,'$0','$3,200']);
 await tap(mode('fair'));
 assert.deepEqual(await data('[!!el("combinedCut"),el("cutSum").textContent,el("leftSum").textContent]'),[false,'$240','$2,960']);
 await tap(mode('high'));await tap(amount(8));await viewport(390,430);
 await tap(amount(3));await type(540);
 assert.deepEqual(await read(),['400','400','540','400','400','400','400','400']);
 await tap(amount(5));await type(55);assert.equal(await js('currentResult'),null);
 await tap(amount(1));await type(450);await tap(amount(5));await type(550);
 assert.equal(await js('currentResult.T'),3540);
 await tap('#finishEntry');await viewport(390,844);
 for(const [width,height,short] of [[320,568,305],[360,640,360],[375,667,375],[390,844,430],[430,932,480]]){
   await viewport(width,height);
   await coverRoundTrip(62,62);
   await tap(amount(2));await viewport(width,short);await focused(2);
   await coverRoundTrip(4,4);await viewport(width,height);
   await put([400,0,610,0,1000,0,0,1000]);
   await advice('端数 $100','席5 or 席8');
   assert.deepEqual(await data('[el("briefOver").textContent,el("briefBet").textContent,el("cutSum").textContent,el("leftSum").textContent]'),['超過 $10','ベット $1,000','$0','$3,010']);
   await tap('#briefInfo');await tap(cut(5));await advice('端数 $100','席5 or 席8');
   await layoutCheck();
   assert.equal(await js('el("exchangeToggle").hidden'),true);
   await put([10,1000,0,1000,0,0,0,1010]);
   assert.deepEqual(await data('[el("exchangeToggle").hidden,el("briefTitle").textContent,el("briefBet").textContent,el("cutSum").textContent]'),[true,'席8から$100','','$100']);
   await put([400,0,690,0,1000,0,0,1000]);
   await advice('端数 $100','席5 or 席8');await layoutCheck();
   assert.equal(await js('el("briefOver").textContent'),'超過 $90');
   await put([10,1000,0,1000,0,0,0,1240]);
   assert.equal(await js('el("exchangeToggle").textContent.includes("$50")'),true);
   await layoutCheck();await tap('#exchangeToggle');
   await advice('端数 $10','席2 or 席4');await layoutCheck();
   await coverRoundTrip(62,3);
   assert.deepEqual(await data('[showingExchange,el("cutSum").textContent,el("leftSum").textContent]'),[true,'$240','$3,010']);
   await tap('#resultJump');await coverRoundTrip(4,62);await tap('#exchangeDetail');await tap('#editJump');
   assert.deepEqual(await data('[showingExchange,el("cutSum").textContent,el("leftSum").textContent]'),[false,'$300','$2,950']);
   await tap('#exchangeToggle');await tap(amount(2));await focused(2);
   assert.equal(await js('showingExchange'),false);
   await tap('#finishEntry');
   await put([400,600,600,600,1300]);
   const middle=async()=>assert.deepEqual(await data(`[el('brief').dataset.state,el('cutSum').textContent,el('leftSum').textContent,
     inputs.slice(0,5).map(f=>f.closest('tr').children[2].textContent),!!document.querySelector('.plan')]`),
     ['ready','$500','$3,000',['$0','$100','$100','$100','$200'],false],'middle seats at '+width);
   await middle();await tap(amount(5));await viewport(width,short);await focused(5);
   await type(1200);await advice('端数 $200','席2〜4から2席、各$100');
   await tap(amount(3));await tap(amount(5));await type(1300);await focused(5);await middle();
   for(const [bet,first,top] of [[1800,'$100','$600'],[1790,'$0','$690'],[2000,'$100','$800'],[2100,'$0','$700']]){
     await tap(amount(3));await tap(amount(5));await type(bet);await focused(5);
     assert.deepEqual(await data(`[inputs[0].closest('tr').children[2].textContent,inputs[4].closest('tr').children[2].textContent,
       el('leftSum').textContent,el('brief').dataset.state,!!document.querySelector('.plan')]`),
       [first,top,'$3,000','ready',false],'conditional smaller bet at '+width+' top '+bet);
   }
   await tap('#finishEntry');await viewport(width,height);
   await put(Array(8).fill(400));
   await layoutCheck();
   const visible=width===320?6:8;
   await tap(amount(1));await viewport(width,short);await layoutCheck(visible);
   if(width===320){
     for(let n=2;n<=8;n++){await tap('#nextSeat');await focused(n)}
     assert(await js('el("seats").scrollTop>0'),'automatic scroll to 8');
     for(let n=7;n>0;n--){await tap('#previousSeat');await focused(n)}
     assert.equal(await js('el("seats").scrollTop'),0,'automatic scroll to 1');
   }
   for(const n of [8,1,5,2,7,3,6,4]){
     if(width===320&&[8,7,1,3].includes(n))await swipe(n>4);
     await tap(amount(n));await focused(n);
     assert.deepEqual(await data('[document.activeElement.selectionStart,document.activeElement.selectionEnd]'),[0,3],'replacement seat '+n);
   }
   await eight();await focused(4);await layoutCheck(visible);
   if(width===320)await swipe(true);
   await eight();await focused(4);await layoutCheck(visible);
   await tap(erase(3));await tap('#entryUndo');await focused(4);
   await eight();
   await tap('#finishEntry');await viewport(width,height);
   await layoutCheck();
   await put([410,450,450,1000,1000]);
   const before=await positions();
   const two=()=>advice('端数 $110','席2 or 席3　$10\n席4 or 席5　$100');
   await two();
   await tap(cut(2));assert.deepEqual(await positions(),before,'static base at '+width);
   await tap('#briefInfo');assert.deepEqual(await positions(),before,'static advice at '+width);
   await two();
   await tap(amount(5));await viewport(width,short);await focused(5);await two();
   await tap(mode('fair'));await focused(5);
   assert.equal(await js('el("brief").dataset.state==="remainder"'),false);
   await tap(mode('high'));await focused(5);await two();
   await tap('#finishEntry');await viewport(width,height);
   await layoutCheck();
 }
 // These heights leave no spare row space for the transparent corner.
 await viewport(390,773);await put([400,710,1000,1000]);
 await layoutCheck();await coverRoundTrip(62,62);await layoutCheck();
 await viewport(390,765);await put([400,610,1000,1000]);
 await tap(amount(1));await layoutCheck();await tap('#finishEntry');
 await put([400,710,1000,1000]);
 for(const [w,h,top,bottom] of [[390,844,47,34],[430,790,47,34],[430,932,59,34]]){
   await viewport(w,h);
   await js(`document.documentElement.style.setProperty('--safe-top','${top}px');document.documentElement.style.setProperty('--safe-bottom','${bottom}px');fitViewport()`);
   await layoutCheck();
   await coverRoundTrip(62,62,top);
   await tap(amount(8));await viewport(w,430);await layoutCheck();
   await tap('#finishEntry');await viewport(w,h);await layoutCheck();
 }
 await js("document.documentElement.style.removeProperty('--safe-top');document.documentElement.style.removeProperty('--safe-bottom')");
 await tap('#hideZone');await white();await tapPoint(40,120);await desk('0');
 for(const [w,h] of [[320,568],[375,667],[430,932],[844,390],[568,320]]){
   await viewport(w,h);
   assert(await js(`[...calculator.querySelectorAll('button')].every(b=>{
     const r=b.getBoundingClientRect();
     return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   })`),'all calculator keys reachable '+w+'x'+h);
   await keys('12-2=');await white();await tapPoint(w-6,6);
   assert(await js('!wrap.inert&&calculator.hidden'));
   await tapPoint(w-6,6);await white();await tapPoint(w/2,h/2);await desk('0');
 }
 console.log('✅ Chrome',touches,'taps, 5 screen pairs, transparent cover, vertical order, scrolling, sequential input, skipping, replacement, clearing, undo, switching, read-only remainders and validation');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 clearTimeout(timeout);sess=undefined;try{await call('Browser.close')}catch{}finally{setTimeout(()=>{if(browser.exitCode===null)browser.kill()},1500).unref()}
});
