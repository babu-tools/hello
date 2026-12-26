// macOS only. Run from the project root with swift tests/gpt/v2-webkit.test.swift.
// Exercise background calculation and native pointer events in a disposable WebKit view.
import Cocoa
import WebKit
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
final class AuditView: NSObject, WKNavigationDelegate {
    var window: NSWindow?
    let config = WKWebViewConfiguration()
    var view: WKWebView!
    let suite: String
    init(source: String, js: String, width: Double) {
        suite=js
        super.init()
        config.websiteDataStore = .nonPersistent()
        let frame=NSRect(x:0,y:0,width:width,height:900)
        view=WKWebView(frame:frame,configuration:config)
        window=NSWindow(contentRect:frame,styleMask:.borderless,backing:.buffered,defer:false)
        window?.contentView=view
        view.navigationDelegate=self
        let url=URL(fileURLWithPath:source)
        view.loadFileURL(url, allowingReadAccessTo:url.deletingLastPathComponent())
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.callAsyncJavaScript(suite,arguments:[:],in:nil,in:.page){ result in
            switch result {
            case .success(let value):
                guard let stats = value as? String else { exit(1) }
                print("WebKit", stats)
                self.window?.makeFirstResponder(self.view)
                self.checkReplacement(0)
            case .failure(let error):
                let issue = error as NSError
                print("WebKit test error", issue.userInfo["WKJavaScriptExceptionMessage"] ?? issue.localizedDescription)
                exit(1)
            }
        }
    }
    // Calling input.focus() alone misses WebKit moving the caret *after* click.
    // Use real mouse events within this off-screen test window, then replace
    // the selection as a numeric keypad would. Never send system-wide events.
    func checkReplacement(_ n: Int) {
        let taps = [0.12, 0.50, 0.89]
        if n == taps.count * 2 {
            print("WebKit: six full replacements in list and keyboard layouts")
            exit(0)
        }
        let height: CGFloat = n < taps.count ? 844 : 430
        window?.setContentSize(NSSize(width:390,height:height))
        let index = [0,7,2,7,0,5][n]
        let fraction = taps[n % taps.count]
        let position = """
        (()=>{
          inputs.forEach(f=>f.value='3000');calculate();fitViewport();
          const r=inputs[\(index)].getBoundingClientRect();
          return [r.left+r.width*\(fraction),r.top+r.height/2];
        })()
        """
        DispatchQueue.main.asyncAfter(deadline:.now()+0.15){
          self.view.evaluateJavaScript(position){ value,_ in
            guard let xy=value as? [Double],xy.count==2,let window=self.window else {exit(1)}
            let pt=NSPoint(x:xy[0],y:height-xy[1])
            guard let testView=self.view else {exit(1)}
            let target=testView.hitTest(pt) ?? testView
            func event(_ t:NSEvent.EventType) -> NSEvent {
                NSEvent.mouseEvent(with:t,location:pt,modifierFlags:[],timestamp:ProcessInfo.processInfo.systemUptime,
                    windowNumber:window.windowNumber,context:nil,eventNumber:0,clickCount:1,pressure:1)!
            }
            target.mouseDown(with:event(.leftMouseDown))
            DispatchQueue.main.asyncAfter(deadline:.now()+0.05){
              target.mouseUp(with:event(.leftMouseUp))
              DispatchQueue.main.asyncAfter(deadline:.now()+0.15){
                let verify = """
                (()=>{
                  const f=inputs[\(index)];
                  if(document.activeElement!==f||f.selectionStart!==0||f.selectionEnd!==4)return false;
                  f.setRangeText('2500',f.selectionStart,f.selectionEnd,'end');
                  f.dispatchEvent(new Event('input',{bubbles:true}));
                  return f.value==='2500'&&el('inputTotal').textContent==='$23,500';
                })()
                """
                self.view.evaluateJavaScript(verify){ result,_ in
                    guard (result as? Bool)==true else {print("Incomplete replacement",n+1);exit(1)}
                    self.checkReplacement(n+1)
                }
              }
            }
          }
        }
    }
}
let source=URL(fileURLWithPath:"baccarat-cut-gpt.html").standardizedFileURL.path
guard FileManager.default.fileExists(atPath:source) else {print("Run from the project root");exit(1)}
let js = #"""
return await (async ()=>{
 const q=s=>document.querySelector(s);
 let passed=0;const check=(ok,reason)=>{if(!ok)throw Error(reason);passed++};
 const put=a=>{inputs.forEach((e,i)=>e.value=String(a[i]||''));calculate()};
 const ready=async()=>{for(let i=0;pendingJob&&i<150;i++)await new Promise(resolve=>setTimeout(resolve,10));check(!pendingJob,'worker timeout')};
 const corner=q('#hideZone');
 const cornerTap=()=>{
   const tap=document.elementFromPoint(document.documentElement.clientWidth-62,62);
   check(tap===corner && getComputedStyle(tap).position==='fixed','top-right corner');
   tap.click();
 };
 check(!q('#calculator').hidden&&corner.hidden,'calculator on launch');
 for(const seq of ['7+3=','20/2=']){
   for(const key of seq)q('[data-key="'+key+'"]').click();
   check(!q('#coverView').hidden&&q('#calculator').hidden,'ten opens white cover');
   if(seq==='7+3='){
     document.elementFromPoint(40,180).click();
     check(!q('#calculator').hidden&&q('#answer').textContent==='0','reset on exit');
   }
 }
 cornerTap();
 q('#presetChip').click();q('#limit-0').value='120000';q('#settingsApply').click();
 const a=[75000,53000,91000,11000];
 put(a);check(pendingJob && !q('.stat-val') && q('#res').innerText.includes('計算中'),'running');
 const w=pendingJob.worker;
 q('[data-mode="fair"]').click();check(pendingJob.worker!==w,'replaced');
 await ready();
 check(q('.stat-val.effnum')?.innerText==='$120,000','finished');
 check(q('.cut-cell').innerText==='$35,870','fair result');
 q('[data-mode="high"]').click();await ready();
 check(q('.cut-cell').innerText==='$38,400','high result');
 put([300020,300040,450110,450090,750110,750110,750000,750040]);check(!!pendingJob,'new task');
 cornerTap();check(!q('#coverView').hidden&&q('.wrap').inert,'hide during work');
 cornerTap();put([110,220,330]);
 check(!pendingJob && q('.stat-val.effnum').innerText==='$660','cancel on low');
 await new Promise(r=>setTimeout(r,100));
 check(q('.stat-val.effnum').innerText==='$660','no stale results');
 put(a);q('#clearBtn').click();check(!pendingJob && !q('.stat-val'),'cancel on clear');
 q('#undoBtn').click();await ready();
 check(q('.stat-val.effnum').innerText==='$120,000','worker undo');
 put(a);put([0.00000001,75000,53000,91000]);check(!pendingJob && !q('.stats') && q('#errors').innerText,'cancel on error');
 put([50000,50000,50000,50000]);await ready();
 check(currentResult.state==='cut'&&q('.stat-val.effnum').innerText==='$120,000','all equal');
 put([10,40000,40000,40000]);await ready();
 check(currentResult.singleChip&&el('exchangeToggle').hidden&&el('briefInfo').textContent==='席2〜4のうち1席','one chip on tied top bets');
 check(el('briefBet').textContent==='ベット $40,000'&&el('briefOver').textContent==='超過 $10'&&el('cutSum').textContent==='$0','worker shows the tied amount without debiting');
 put([110,40000,40000,40000]);await ready();
 check(currentResult.exchange?.finalEffectiveTotal===120000&&!el('exchangeToggle').hidden,'worker exchange available');
 el('exchangeToggle').click();
 check(showingExchange&&el('briefTitle').textContent==='端数 $20'&&el('leftSum').textContent==='$120,020','worker exchange preview');
 put([3010,0,39000,0,0,0,0,78000]);
 check(pendingJob&&!showingExchange&&el('exchangeToggle').hidden&&!q('.plan'),'remove stale offer at worker start');
 await ready();
 check(el('briefTitle').textContent==='席8から$100'&&currentResult.singleChip&&el('exchangeDetail').hidden,'the top bet pays in background result');
 check(!el('briefBet').textContent&&!el('briefOver').textContent,'clear the previous candidates and overage');
 put([3110,0,39000,0,0,0,0,78000]);await ready();
 check(el('briefInfo').textContent==='席1（有志）'&&currentResult.relief.saved===90&&el('exchangeDetail').hidden,'ordinary relief at $110 over');
 put([50000,50000,50000,50000]);await ready();
 // $120,100 limit: $19,900 per seat first, then another $100 from any three.
 q('#presetChip').click();q('#limit-0').value='120100';q('#settingsApply').click();await ready();
 const checkExtra=()=>{
   check(el('briefTitle').textContent==='端数 $300'&&el('briefInfo').textContent==='席1〜4から3席、各$100','worker candidate group');
   check(!q('[data-pick],[data-choose],.plan button')&&q('.plan').textContent===el('briefInfo').textContent,'read only advice');
   check([...document.querySelectorAll('.cut-cell')].slice(0,4).every(n=>n.textContent==='$19,900'),'same base for each candidate');
   check(el('cutSum').textContent==='$79,600'&&!el('combinedCut')&&el('leftSum').textContent==='$120,400','worker excludes the uncollected $300');
   check(q('.stat-val.effnum').textContent==='$120,400'&&q('.rtable tfoot .effnum').textContent==='$120,400','worker and detail totals match');
 };
 checkExtra();
 q('.seat-num[data-seat="2"]').click();q('#undoBtn').click();
 check(!!pendingJob&&!q('[data-manual-cut]')&&el('brief').dataset.state!=='remainder','no stale advice during undo');
 await ready();checkExtra();
 q('#presetChip').click();q('#settingsApply').click();await ready();checkExtra();
 q('#clearBtn').click();q('#undoBtn').click();
 check(!!pendingJob,'pending restoration');
 inputs[3].value='';inputs[3].dispatchEvent(new Event('input',{bubbles:true}));await ready();
 check(currentResult.T===150000&&el('inputTotal').textContent==='$150,000'&&!el('briefInfo').textContent.includes('席1〜4'),'edit discards in-flight advice');
 put([16000,55500,16000,17000,31500]);
 check(!!pendingJob,'worker runs the restored split');await ready();
 check(el('briefTitle').textContent==='端数 $100'&&el('briefInfo').textContent==='席1 or 席3','worker restores the volunteer group');
 check(el('cutSum').textContent==='$15,800'&&el('leftSum').textContent==='$120,200','worker shows the common sums only');
 check(currentResult.rows.map(r=>r.cut).join(',')==='1300,9100,1300,1400,2700','worker common cuts');
 put([300,24000,24000,24000,48300]);
 check(!!pendingJob&&!q('[data-manual-cut]'),'old advice cleared for new middle group');await ready();
 check(currentResult.rows.map(r=>r.cut).join(',')==='0,100,100,100,200','worker equalizes the three middle seats');
 check(el('brief').dataset.state==='ready'&&el('cutSum').textContent==='$500'&&el('leftSum').textContent==='$120,100','worker equalized totals');
 check(q('[data-equal-cut]').textContent.includes('0.01ポイント未満')&&!q('.plan'),'small nonzero difference in detail only');
 put([19900,20000,20000,20000,40900]);
 check(!!pendingJob,'worker computes the lower contribution');await ready();
 check(currentResult.sharedCut.amount===19900&&currentResult.rows.map(r=>r.cut).join(',')==='100,100,100,100,300','worker shared red amounts');
 check(q('[data-equal-cut]').textContent.includes('$19,900の席は$100')&&!q('.plan')&&el('leftSum').textContent==='$120,100','worker shared detail and total');
 put([19300,20800,20800,63800]);await ready();
 check(!currentResult.sharedCut&&!q('.plan')&&currentResult.rows.map(r=>r.cut).join(',')==='0,100,100,4400','worker pair without a voluntary extra');
 check(el('leftSum').textContent==='$120,100'&&!q('[data-equal-cut]').textContent.includes('$19,900'),'no stale contribution');
 q('#clearBtn').click();inputs[0].focus();
 const write=v=>{const field=inputs[editing];field.value=v;field.dispatchEvent(new Event('input',{bubbles:true}))};
 write('460');q('#skipSeat').click();write('550');q('#nextSeat').click();write('3000');
 check(editing===3&&inputs[1].value===''&&currentResult.T===4010,'empty seat skipped in order');
 inputs[0].focus();check(inputs[0].selectionStart===0&&inputs[0].selectionEnd===3,'field selected for replacement');
 q('.seat-num[data-seat="3"]').click();q('#undoBtn').click();
 check(inputs[2].value==='550'&&editing===0,'undo does not move the active seat');
 q('#finishEntry').click();check(editing===-1,'finish editing');
 return JSON.stringify({passed});
})();
"""#
let audit=AuditView(source:source,js:js,width:390)
DispatchQueue.main.asyncAfter(deadline:.now()+45){print("Timeout");exit(1)}
app.run()
