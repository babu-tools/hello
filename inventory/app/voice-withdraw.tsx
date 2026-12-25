"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { parseWithdrawal, type VoiceItem, type WithdrawalDraft } from "@/lib/voice-withdraw";
type Recognition = { lang: string; continuous: boolean; interimResults: boolean; onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void; abort: () => void };
type Movement = { id: string; action: string; delta: number; stock_before: number|null; stock_after: number|null; batch_id: string; item_name: string; units: number; units_per_case: number; unit_name: string; created_at: string };
type Props = { items: VoiceItem[]; suppliers: { id: number; name: string }[]; busy: boolean; post: (body: Record<string,unknown>, message?: string) => Promise<boolean> };
function format(units: number, perCase: number, unit: string) { return `${Math.floor(units / perCase)}ケース${units % perCase ? `＋${units % perCase}${unit}` : ""}`; }
export function VoiceWithdraw({ items, suppliers, busy, post }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [rows, setRows] = useState<WithdrawalDraft[]>([]);
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(false);
  const [interim, setInterim] = useState("");
  const [notice, setNotice] = useState("");
  const [movements, setMovements] = useState<Movement[]>([]);
  const [historyError, setHistoryError] = useState("");
  const recognition = useRef<Recognition | null>(null);
  const saving = useRef(false);
  const requestId = useRef<string | null>(null);
  const ctor = () => { const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }; return w.SpeechRecognition || w.webkitSpeechRecognition; };
  useEffect(() => {
    const recover = (event: Event) => { const body = (event as CustomEvent).detail; if (body?.action === "withdrawMany" && body.requestId === requestId.current) { setRows([]); requestId.current=null; void history(); setNotice("持ち出しの保存結果を確認しました。"); } };
    window.addEventListener("stockroom:mutation-recovered",recover);
    return () => window.removeEventListener("stockroom:mutation-recovered",recover);
  }, []);
  useEffect(() => { setSupported(!!ctor()); return () => { const r=recognition.current; recognition.current=null; r?.abort(); }; }, []);
  async function history() {
    try { const r=await fetch("/api/withdrawals", { cache:"no-store" }); const j=await r.json() as { error?:string; movements:Movement[] }; if (!r.ok) throw new Error(j.error); setMovements(j.movements); setHistoryError(""); }
    catch { setHistoryError("履歴を読み込めませんでした。もう一度開いてください。"); }
  }
  function stop() { const r=recognition.current; recognition.current=null; r?.abort(); setListening(false); setInterim(""); }
  function changeOpen(value: boolean) { if (saving.current) return; if (!value) stop(); setOpen(value); if (value) void history(); }
  function listen() {
    if (listening) { recognition.current?.stop(); return; }
    const Constructor=ctor(); if (!Constructor) { setNotice("この環境ではマイク入力に対応していません。入力欄でキーボードの音声入力を使えます。"); return; }
    const r=new Constructor(); recognition.current=r; r.lang="ja-JP"; r.continuous=true; r.interimResults=true;
    setNotice(""); setInterim("");
    r.onresult=e=>{
      if (recognition.current!==r) return;
      let final="", partial="";
      for(let i=e.resultIndex;i<e.results.length;i++) { if(e.results[i].isFinal) final+=e.results[i][0].transcript+"\n"; else partial+=e.results[i][0].transcript; }
      if(final) setText(t=>t+(t&&!t.endsWith("\n")?"\n":"")+final);
      setInterim(partial);
    };
    r.onerror=e=>{ if(recognition.current!==r)return; setNotice(e.error==="not-allowed" || e.error==="service-not-allowed" ? "マイクを許可してください。使えない場合は、入力欄でキーボードの音声入力を使えます。" : e.error==="no-speech" ? "音声を聞き取れませんでした。もう一度話してください。" : "音声入力が止まりました。文字入力やキーボードの音声入力も使えます。"); };
    r.onend=()=>{ if(recognition.current===r) { recognition.current=null; setListening(false); setInterim(""); } };
    try { r.start(); setListening(true); } catch { stop(); setNotice("音声入力を開始できませんでした。入力欄に直接入力してください。"); }
  }
  function update(key:string, patch:Partial<WithdrawalDraft>) { requestId.current=null; setRows(all=>all.map(r=>r.key===key?{...r,...patch,issue:""}:r)); }
  function addText() {
    const parsed=parseWithdrawal(text,items); if(!parsed.length){setNotice("品目名と数量を入力してください。");return;}
    requestId.current=null; setRows(r=>[...r,...parsed]); setText(""); setNotice("");
  }
  const totals=new Map<number,number>();
  rows.forEach(r=>{const item=items.find(i=>i.id===r.itemId);if(item)totals.set(item.id,(totals.get(item.id)||0)+r.cases*item.units_per_case+r.loose);});
  function error(row:WithdrawalDraft) {
    const item=items.find(i=>i.id===row.itemId);
    if(row.issue)return row.issue;
    if(!item)return "品目を選んでください。";
    if(!Number.isInteger(row.cases)||!Number.isInteger(row.loose)||row.cases<0||row.cases>10000||row.loose<0||row.loose>=item.units_per_case)return `バラは0〜${item.units_per_case-1}${item.unit_name}で入力してください。`;
    if(row.cases*item.units_per_case+row.loose<=0)return "数量を入力してください。";
    const total=totals.get(item.id)||0;
    if(total>1000000)return "数量が大きすぎます。";
    if(total>item.warehouse_units)return "在庫不足です。同じ品目の合計も確認してください。";
    return "";
  }
  const blocked=!rows.length||rows.some(r=>!!error(r))||totals.size>100||listening||!!text.trim();
  async function submit() {
    if(blocked||busy||saving.current)return;
    saving.current=true;
    requestId.current ||= crypto.randomUUID();
    const entries=[...totals].map(([itemId,units])=>{const item=items.find(i=>i.id===itemId)!;return {itemId,cases:Math.floor(units/item.units_per_case),loose:units%item.units_per_case,perCase:item.units_per_case};});
    try { const ok=await post({action:"withdrawMany",requestId:requestId.current,entries},`${entries.length}品目をまとめて持ち出しました。`);if(ok){setRows([]);requestId.current=null;await history();setNotice("持ち出しを記録しました。");} }
    finally { saving.current=false; }
  }
  const example=items.slice(0,2).map((i,n)=>`${i.name}を${n+1}ケース`).join("、");
  return <>
    <button className="row-button strong" onClick={()=>changeOpen(true)}><Mic size={16}/>音声・まとめて持ち出す</button>
    <Dialog open={open} onOpenChange={changeOpen}><DialogContent className="form-dialog voice-dialog"><DialogHeader><DialogTitle>まとめて持ち出す</DialogTitle><DialogDescription>品目と数量を話して、一覧を確認してから確定します。</DialogDescription></DialogHeader>
      <div className="voice-input">
        <button className={listening?"primary-button recording":"row-button strong"} onClick={listen} disabled={!supported||busy}>{listening?<MicOff size={17}/>:<Mic size={17}/>} {listening?"音声入力を止める":"マイクで話す"}</button>
        {!supported&&<p className="field-note">この環境では入力欄を選び、キーボードの音声入力を使ってください。</p>}
        <label className="field">話した内容・文字入力<textarea rows={3} value={text} disabled={busy} onChange={e=>setText(e.target.value)} placeholder={example||"品目名を2ケース、別の品目を3個"}/></label>
        <p className="field-note">例：{example||"品目名を2ケース"}。何回かに分けて一覧へ追加できます。</p>
        {listening&&<p className="voice-listening" role="status">{interim||"聞き取り中です…"}</p>}
        {notice&&<p className="field-note" role="status">{notice}</p>}
        <button className="row-button" onClick={addText} disabled={busy||listening||!text.trim()}><Plus size={16}/>確認一覧に追加</button>
      </div>
      <div className="voice-review"><div className="voice-review-heading"><strong>確認一覧（{rows.length}行）</strong><button className="subtle-button" disabled={busy} onClick={()=>{requestId.current=null;setRows(r=>[...r,{key:crypto.randomUUID(),spokenName:"手入力",itemId:null,cases:0,loose:0,issue:""}]);}}>手入力で追加</button></div>
        {!rows.length&&<p className="field-note">まだ在庫は減りません。ここで品目・数量を確認してください。</p>}
        {rows.map(row=>{const item=items.find(i=>i.id===row.itemId);const problem=error(row);return <div className="voice-review-row" key={row.key}>
          <label className="field voice-item">品目<select disabled={busy} value={row.itemId??""} onChange={e=>update(row.key,{itemId:Number(e.target.value)||null})}><option value="">「{row.spokenName}」の品目を選択</option>{items.map(i=><option value={i.id} key={i.id}>{i.name} · {suppliers.find(s=>s.id===i.supplier_id)?.name||"発注元未設定"}</option>)}</select></label>
          <label className="field">ケース<input disabled={busy} type="number" min={0} max={10000} value={row.cases} onChange={e=>update(row.key,{cases:Number(e.target.value)})}/></label>
          <label className="field">バラ（{item?.unit_name||"単位"}）<input disabled={busy} type="number" min={0} max={item?item.units_per_case-1:undefined} value={row.loose} onChange={e=>update(row.key,{loose:Number(e.target.value)})}/></label>
          <button className="subtle-button voice-remove" disabled={busy} aria-label={`${row.spokenName}の行を削除`} onClick={()=>{requestId.current=null;setRows(all=>all.filter(r=>r.key!==row.key));}}><Trash2 size={17}/></button>
          {item&&<p className="field-note voice-row-detail">1ケース＝{item.units_per_case}{item.unit_name} · 現在 {format(item.warehouse_units,item.units_per_case,item.unit_name)} · 持ち出し後 {format(Math.max(0,item.warehouse_units-(totals.get(item.id)||0)),item.units_per_case,item.unit_name)}</p>}
          {problem&&<p className="voice-row-error" role="alert">{problem}</p>}
        </div>;})}
      </div>
      {text.trim()&&rows.length>0&&<p className="field-note">未追加の入力があります。一覧へ追加するか、入力欄を空にしてください。</p>}
      <DialogFooter><button className="row-button" disabled={busy} onClick={()=>changeOpen(false)}>閉じる</button><button className="primary-button" disabled={busy||blocked} onClick={()=>void submit()}>{busy?"記録中…":`${totals.size}品目をまとめて持ち出す`}</button></DialogFooter>
      <details className="voice-history"><summary>最近の在庫変更履歴</summary>{historyError?<p role="alert">{historyError}</p>:movements.length?movements.map(m=><div className="voice-history-row" key={m.id}><time>{new Date(m.created_at).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}</time><strong>{m.item_name}</strong><span>{({receive:"受取",withdraw:"持ち出し",withdrawMany:"持ち出し",setStock:"実数修正",restoreCompletion:"受取取消",undoReceipts:"受取取消",saveItem:"初期在庫"} as Record<string,string>)[m.action] ?? "在庫変更"} {m.delta > 0 ? "＋" : "−"}{format(m.units,m.units_per_case,m.unit_name)}{m.stock_after !== null && <small>変更後 {format(m.stock_after,m.units_per_case,m.unit_name)}</small>}</span></div>):<p className="field-note">今後の受取・持ち出し・実数修正がここに表示されます。</p>}</details>
    </DialogContent></Dialog>
  </>;
}
