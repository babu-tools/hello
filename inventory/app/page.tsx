"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowRight, ArrowUpRight, Boxes, Check, CircleHelp, ClipboardList, Clock3, Copy, LayoutGrid, Mail, MoreHorizontal, PackageCheck, Plus, Printer, Settings2, Trash2, Warehouse } from "lucide-react";
import { toast } from "sonner";
import { Sidebar, SidebarProvider } from "@/components/ui/sidebar";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Toaster } from "@/components/ui/sonner";
import { PrintReport } from "./print-report";
import { VoiceWithdraw } from "./voice-withdraw";

type Item = { id: number; name: string; supplier_id: number | null; kind: "warehouse" | "store"; unit_name: string; units_per_case: number; store_base_units: number; reorder_line_units: number; fixed_order_cases: number; lead_days: number; warehouse_units: number; active: number };
type Supplier = { id: number; name: string };
type Line = { id: number; item_id: number; batch_id: string | null; cases: number; units_per_case: number; received_units: number; cancelled_units: number; status: "draft" | "sent" | "closed"; last_closed_action: "receive" | "cancel" | null; last_closed_units: number; last_closed_stock_credited: number; sent_at: string | null; due_date: string | null; hidden_at: string | null; item_name: string | null; supplier_name: string | null; supplier_id_at_order: number | null; unit_name_at_order: string | null };
type OrderEvent = { id: number; order_line_id: number; event_type: "receive" | "cancel_remaining" | "undo_receipts" | "restore_completion"; received_delta: number; cancelled_delta: number; warehouse_delta: number; created_at: string };
type State = { revision: number; items: Item[]; lines: Line[]; events: OrderEvent[]; suppliers: Supplier[]; settings: Record<string, string> };
type View = "ホーム" | "発注リスト" | "到着待ち" | "倉庫在庫" | "品目設定";
type ItemForm = { expectedRevision?: number; id?: number; name: string; supplierId: number | null; kind: "warehouse" | "store"; unitName: string; unitsPerCase: number; reorderLineUnits: number; fixedOrderCases: number; leadDays: number; warehouseUnits: number };
type WebTool = { name: string; title: string; description: string; inputSchema: object; annotations: { readOnlyHint: boolean; untrustedContentHint: boolean }; execute: (input: unknown) => Promise<unknown> };
type WebContext = { registerTool: (tool: WebTool, options: { signal: AbortSignal }) => void | Promise<void> };
const blankItem: ItemForm = { name: "", supplierId: null, kind: "warehouse", unitName: "個", unitsPerCase: 1, reorderLineUnits: 1, fixedOrderCases: 1, leadDays: 2, warehouseUnits: 0 };
const nav: { label: View; icon: typeof LayoutGrid }[] = [
  { label: "ホーム", icon: LayoutGrid }, { label: "発注リスト", icon: ClipboardList },
  { label: "到着待ち", icon: Clock3 }, { label: "倉庫在庫", icon: Warehouse }, { label: "品目設定", icon: Settings2 },
];
function splitUnits(units: number, perCase: number) { return { cases: Math.floor(units / perCase), loose: units % perCase }; }
function displayUnits(units: number, item: Pick<Item, "units_per_case" | "unit_name">) {
  const q = splitUnits(units, item.units_per_case);
  return `${q.cases}ケース${q.loose ? ` + ${q.loose}${item.unit_name}` : ""}`;
}
function historicalItem(line: Line, item: Item): Item { return line.status === "draft" ? item : { ...item, name: line.item_name ?? item.name, unit_name: line.unit_name_at_order ?? item.unit_name, supplier_id: line.item_name ? line.supplier_id_at_order : item.supplier_id }; }
function remaining(line: Line) { return line.cases * line.units_per_case - line.received_units - line.cancelled_units; }
function todayJst() { return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
function daysFromToday(date: string) { return Math.round((Date.parse(date + "T00:00:00Z") - Date.parse(todayJst() + "T00:00:00Z")) / 86400000); }
function pendingStatus(line: Line) {
  const d = daysFromToday(line.due_date ?? todayJst());
  if (d < 0) return { label: `予定日から${-d}日遅れ`, tone: "danger" };
  if (d <= 1) return { label: d === 0 ? "今日が到着目安" : "明日が到着目安", tone: "neutral" };
  return { label: `あと${d}日`, tone: "neutral" };
}
function dateLabel(iso: string | null) { return iso ? new Date(iso).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" }) : "—"; }
function dateTimeLabel(iso: string) { return new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }); }
function orderEventText(event: OrderEvent, line: Line, item: Item) {
  const unit = { units_per_case: line.units_per_case, unit_name: item.unit_name };
  if (event.event_type === "receive") return `受取 ${displayUnits(event.received_delta, unit)}を登録`;
  if (event.event_type === "cancel_remaining") return `未着 ${displayUnits(event.cancelled_delta, unit)}を取消`;
  const parts = [];
  if (event.received_delta) parts.push(`受取 ${displayUnits(-event.received_delta, unit)}を戻した`);
  if (event.cancelled_delta) parts.push(`残数取消 ${displayUnits(-event.cancelled_delta, unit)}を戻した`);
  return parts.join("・");
}

export default function Home() {
  const [data, setData] = useState<State>({ revision: 0, items: [], lines: [], events: [], suppliers: [], settings: {} });
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const dataRef = useRef(data);
  const pendingRequest = useRef<{ signature: string; body: Record<string,unknown> } | null>(null);
  const [retryNeeded, setRetryNeeded] = useState(false);
  const setPendingRequest = (value: {signature:string;body:Record<string,unknown>} | null) => {
    pendingRequest.current = value;
    try { if (value) sessionStorage.setItem("stockroom-pending-mutation",JSON.stringify(value)); else sessionStorage.removeItem("stockroom-pending-mutation"); } catch { /* In-memory receipt still protects retries in this tab. */ }
  };
  useEffect(() => {
    try { const saved = sessionStorage.getItem("stockroom-pending-mutation"); if (saved) { const value=JSON.parse(saved); if (typeof value?.signature === "string" && typeof value?.body?.requestId === "string") { pendingRequest.current=value; setRetryNeeded(true); } } } catch { /* Ignore unavailable browser storage. */ }
  }, []);
  const loadSequence = useRef(0);
  const pauseRefresh = useRef(false);
  const [view, setView] = useState<View>("ホーム");
  const [deliveryTab, setDeliveryTab] = useState<"waiting" | "completed">("waiting");
  const [expandedStockId, setExpandedStockId] = useState<number | null>(null);
  const [itemForm, setItemForm] = useState<ItemForm | null>(null);
  const [qty, setQty] = useState<{ kind: "withdraw" | "setStock" | "receive"; expectedRevision: number; item: Item; line?: Line } | null>(null);
  const [qtyCases, setQtyCases] = useState(0);
  const [qtyLoose, setQtyLoose] = useState(0);
  const [recipientOpen, setRecipientOpen] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [sendOpen, setSendOpen] = useState(false);
  const [mailOpened, setMailOpened] = useState(false);
  const [sendRevision, setSendRevision] = useState(0);
  const [cancelLine, setCancelLine] = useState<Line | null>(null);
  const [restoreLine, setRestoreLine] = useState<Line | null>(null);
  const [deleteLine, setDeleteLine] = useState<Line | null>(null);
  const [bulkDeleteLines, setBulkDeleteLines] = useState<Line[] | null>(null);
  const [deletedHistoryVisible, setDeletedHistoryVisible] = useState(false);
  const [undoLine, setUndoLine] = useState<Line | null>(null);
  const [historyLine, setHistoryLine] = useState<Line | null>(null);
  const [archiveItem, setArchiveItem] = useState<Item | null>(null);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [manualSelection, setManualSelection] = useState("");
  const [draftSearch, setDraftSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [supplierEditId, setSupplierEditId] = useState<number | null>(null);
  const [supplierName, setSupplierName] = useState("");
  const [nowTick, setNowTick] = useState(0);
  const [printGeneratedAt, setPrintGeneratedAt] = useState(() => new Date().toISOString());

  function printInventoryReport() {
    flushSync(() => setPrintGeneratedAt(new Date().toISOString()));
    window.print();
  }

  function navigateTo(nextView: View) {
    if (nextView === view) return;
    setView(nextView);
    setSupplierFilter("all");
    setManualSelection("");
    setDraftSearch("");
    setDeletedHistoryVisible(false);
  }

  const load = useCallback(async () => {
    try {
      const sequence = ++loadSequence.current;
      const response = await fetch("/api", { cache: "no-store" });
      const json = await response.json() as State & { error?: string };
      if (!response.ok) throw new Error(json.error || "読み込めませんでした。");
      if (sequence !== loadSequence.current) return false;
      dataRef.current = json;
      setData(json);
      setRecipientEmail(json.settings.recipient_email || "");
      setLoadError("");
      return true;
    } catch (error) { setLoadError(error instanceof Error ? error.message : "読み込めませんでした。"); return false; }
    finally { setLoaded(true); }
  }, []);
  useEffect(() => {
    const refresh = () => { if (!pauseRefresh.current && !savingRef.current && !pendingRequest.current && document.visibilityState === "visible" && !document.querySelector('[role="dialog"], [role="alertdialog"]')) void load(); };
    const initial = window.setTimeout(() => void load(), 0);
    const timer = setInterval(() => { setNowTick(n => n + 1); refresh(); }, 15_000);
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { clearTimeout(initial); clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);
  pauseRefresh.current = !!(itemForm || qty || sendOpen || recipientOpen || supplierOpen || cancelLine || restoreLine || undoLine || archiveItem || deleteLine || bulkDeleteLines);
  const post = useCallback(async (body: Record<string, unknown>, message?: string) => {
    if (savingRef.current) return false;
    const signature = JSON.stringify(body);
    if (pendingRequest.current && pendingRequest.current.signature !== signature) {
      toast.error("前の保存結果を確認してから操作してください。画面上部の「保存結果を再確認」を押してください。"); return false;
    }
    const request = pendingRequest.current ?? { signature, body: { ...body, requestId: body.requestId ?? crypto.randomUUID(), expectedRevision: body.expectedRevision ?? dataRef.current.revision } };
    setPendingRequest(request);
    savingRef.current = true; setBusy(true);
    ++loadSequence.current;
    try {
      const response = await fetch("/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request.body) });
      const json = await response.json() as { error?: string };
      if (!response.ok) {
        if (response.status < 500) { setPendingRequest(null); setRetryNeeded(false); }
        if (response.status === 409) await load();
        throw new Error(json.error || "保存できませんでした。");
      }
      setPendingRequest(null); setRetryNeeded(false);
      const refreshed = await load();
      if (refreshed && message) toast.success(message);
      if (!refreshed) toast.warning("保存は完了しました。表示を更新するため再読み込みしてください。");
      return true;
    } catch (error) {
      if (pendingRequest.current) setRetryNeeded(true);
      toast.error(pendingRequest.current ? "通信が途切れたため保存結果を確認できません。『保存結果を再確認』で同じ操作を安全に確認できます。" : error instanceof Error ? error.message : "保存できませんでした。"); return false;
    } finally { savingRef.current = false; setBusy(false); }
  }, [load]);
  const postRef = useRef(post);
  useEffect(() => { dataRef.current = data; postRef.current = post; }, [data, post]);
  useEffect(() => {
    const context = (document as Document & { modelContext?: WebContext }).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    const register = (tool: WebTool) => { void Promise.resolve(context.registerTool(tool, { signal: lifecycle.signal })).catch(console.error); };
    register({
      name: "get_stockroom_status", title: "在庫と発注の状況を見る",
      description: "登録品目、倉庫在庫、発注リスト、到着待ちを読み取ります。",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, untrustedContentHint: false },
      async execute() {
        const state = dataRef.current;
        return { items: state.items.filter((item) => item.active).map((item) => ({ id: item.id, name: item.name, kind: item.kind, warehouseUnits: item.kind === "warehouse" ? item.warehouse_units : null, unitsPerCase: item.units_per_case, unitName: item.unit_name })), draftCount: state.lines.filter((line) => line.status === "draft").length, pendingCount: state.lines.filter((line) => line.status === "sent").length };
      },
    });
    register({
      name: "add_item_to_order_list", title: "品目を発注リストへ追加",
      description: "登録済みの品目を指定したケース数で発注リストに追加します。メールは送信しません。",
      inputSchema: { type: "object", properties: { itemId: { type: "integer", minimum: 1 }, cases: { type: "integer", minimum: 1 } }, required: ["itemId"], additionalProperties: false },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      async execute(input) {
        const value = input as { itemId?: number; cases?: number };
        if (!Number.isInteger(value?.itemId) || !dataRef.current.items.some((item) => item.id === value.itemId && item.active)) throw new Error("登録済みの品目を指定してください。");
        if (value.cases !== undefined && (!Number.isInteger(value.cases) || value.cases < 1)) throw new Error("ケース数を確認してください。");
        const ok = await postRef.current({ action: "draftAdd", itemId: value.itemId, cases: value.cases }, "発注リストに追加しました。");
        if (!ok) throw new Error("発注リストに追加できませんでした。");
        return { added: true, itemId: value.itemId };
      },
    });
    return () => lifecycle.abort();
  }, []);

  const integrityIssues = data.lines.filter(line => {
    const total=line.cases*line.units_per_case, accounted=line.received_units+line.cancelled_units;
    return total<=0 || line.received_units<0 || line.cancelled_units<0 || accounted>total || (line.status==="sent" && accounted>=total) || (line.status==="closed" && accounted!==total);
  });
  const duplicateDrafts = data.lines.filter(line => line.status==="draft" && data.lines.some(other => other.status==="draft" && other.item_id===line.item_id && other.id<line.id));
  const invalidStocks = data.items.filter(item => !Number.isSafeInteger(item.warehouse_units) || item.warehouse_units<0);
  const activeItems = data.items.filter((item) => item.active);
  const itemMap = useMemo(() => new Map(data.items.map((item) => [item.id, item])), [data.items]);
  const drafts = data.lines.filter((line) => line.status === "draft" && itemMap.has(line.item_id));
  const pending = data.lines.filter((line) => line.status === "sent" && itemMap.has(line.item_id));
  const history = data.lines.filter((line) => line.status === "closed" && !line.hidden_at && itemMap.has(line.item_id));
  const deletedHistory = data.lines.filter((line) => line.status === "closed" && !!line.hidden_at && itemMap.has(line.item_id));
  const pendingCounts = new Map<number, number>();
  for (const line of pending) pendingCounts.set(line.item_id, (pendingCounts.get(line.item_id) ?? 0) + 1);
  const candidates = activeItems.filter((item) => item.kind === "warehouse"
    && !drafts.some((line) => line.item_id === item.id)
    && !pending.some((line) => line.item_id === item.id)
    && item.warehouse_units < item.reorder_line_units);
  const urgent = pending.filter((line) => daysFromToday(line.due_date ?? todayJst()) < 0);
  const soon = pending.filter((line) => daysFromToday(line.due_date ?? todayJst()) >= 0 && daysFromToday(line.due_date ?? todayJst()) <= 1);
  const warehouseItems = activeItems.filter((item) => item.kind === "warehouse");
  const supplierNameFor = (item: Item) => data.suppliers.find((supplier) => supplier.id === item.supplier_id)?.name ?? "発注元未設定";
  const matchesSupplier = (item: Item) => supplierFilter === "all" || (supplierFilter === "unassigned" ? item.supplier_id === null : item.supplier_id === Number(supplierFilter));
  const visibleItems = activeItems.filter(matchesSupplier);
  const visibleDrafts = drafts.filter((line) => matchesSupplier(itemMap.get(line.item_id)!)).sort((a, b) => {
    const first = itemMap.get(a.item_id)!;
    const second = itemMap.get(b.item_id)!;
    if (first.supplier_id === null) return second.supplier_id === null ? 0 : 1;
    if (second.supplier_id === null) return -1;
    return supplierNameFor(first).localeCompare(supplierNameFor(second), "ja");
  });
  const searchText = draftSearch.trim().toLowerCase();
  const matchingDrafts = searchText ? visibleDrafts.filter((line) => {
    const item = itemMap.get(line.item_id)!;
    return item.name.toLowerCase().includes(searchText) || supplierNameFor(item).toLowerCase().includes(searchText);
  }) : visibleDrafts;
  const draftGroups = Array.from(matchingDrafts.reduce((groups, line) => {
    const item = itemMap.get(line.item_id)!;
    const key = String(item.supplier_id ?? "unassigned");
    if (!groups.has(key)) groups.set(key, { key, name: supplierNameFor(item), lines: [] as Line[] });
    groups.get(key)!.lines.push(line);
    return groups;
  }, new Map<string, { key: string; name: string; lines: Line[] }>()).values());
  const visiblePending = pending.filter((line) => matchesSupplier(historicalItem(line,itemMap.get(line.item_id)!)));
  const visibleHistory = history.filter((line) => matchesSupplier(historicalItem(line,itemMap.get(line.item_id)!)));
  const visibleDeletedHistory = deletedHistory.filter((line) => matchesSupplier(historicalItem(line,itemMap.get(line.item_id)!)));
  const visibleCandidates = candidates.filter(matchesSupplier);
  const visibleWarehouseItems = warehouseItems.filter(matchesSupplier);
  const visibleManualItems = visibleItems.filter((item) => !drafts.some((line) => line.item_id === item.id)
    && (item.kind !== "warehouse" || !pending.some((line) => line.item_id === item.id)));
  const historyLineEvents = historyLine ? data.events.filter((event) => event.order_line_id === historyLine.id) : [];
  const selectedSupplierName = supplierFilter === "all" ? "すべての発注元" : supplierFilter === "unassigned" ? "発注元未設定" : data.suppliers.find((supplier) => supplier.id === Number(supplierFilter))?.name ?? "発注元";
  const recipient = data.settings.recipient_email || "";
  const formWarehouseUnits = itemForm?.kind === "warehouse" ? (itemForm.id ? itemMap.get(itemForm.id)?.warehouse_units ?? 0 : itemForm.warehouseUnits) : 0;
  const formAwaitingDelivery = !!itemForm?.id && pending.some((line) => line.item_id === itemForm.id);
  const formAlreadyListed = !!itemForm?.id && drafts.some((line) => line.item_id === itemForm.id);
  const formBelowLine = !!itemForm && itemForm.reorderLineUnits > 0 && formWarehouseUnits < itemForm.reorderLineUnits && !formAwaitingDelivery && !formAlreadyListed;
  const qtyPerCase = qty?.kind === "receive" && qty.line ? qty.line.units_per_case : qty?.item.units_per_case ?? 1;
  const dateToday = new Date().toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", weekday: "long" });
  void nowTick;

  function openQty(kind: "withdraw" | "setStock" | "receive", item: Item, line?: Line) {
    setQty({ kind, item, line, expectedRevision: data.revision });
    const initial = kind === "setStock" ? splitUnits(item.warehouse_units, item.units_per_case) : { cases: 0, loose: 0 };
    setQtyCases(initial.cases); setQtyLoose(initial.loose);
  }
  function openItem(item?: Item) {
    setItemForm(item ? { expectedRevision: data.revision, id: item.id, name: item.name, supplierId: item.supplier_id, kind: item.kind, unitName: item.unit_name, unitsPerCase: item.units_per_case, reorderLineUnits: item.reorder_line_units, fixedOrderCases: item.fixed_order_cases, leadDays: item.lead_days, warehouseUnits: item.warehouse_units } : { ...blankItem, expectedRevision: data.revision, supplierId: supplierFilter !== "all" && supplierFilter !== "unassigned" ? Number(supplierFilter) : null });
  }
  function openSupplierEditor(supplier?: Supplier) {
    setSupplierEditId(supplier?.id ?? null);
    setSupplierName(supplier?.name ?? "");
    setSupplierOpen(true);
  }
  async function saveItem() {
    if (!itemForm) return;
    const ok = await post({ action: "saveItem", ...itemForm }, itemForm.id ? "品目を更新しました。" : "品目を追加しました。");
    if (ok) setItemForm(null);
  }
  async function saveQty() {
    if (!qty) return;
    const ok = await post({ action: qty.kind, expectedRevision: qty.expectedRevision, itemId: qty.item.id, id: qty.line?.id, cases: qtyCases, loose: qtyLoose }, qty.kind === "receive" ? "納品を記録しました。" : "倉庫在庫を更新しました。");
    if (ok) setQty(null);
  }
  async function addCandidates(items: Item[]) {
    if (!items.length) return;
    const ok = await post({ action: "draftAddMany", itemIds: items.map((item) => item.id) }, `${items.length}品目を発注リストに追加しました。`);
    if (ok) navigateTo("発注リスト");
  }
  const emailSubject = `【発注依頼】${todayJst()} ${selectedSupplierName}`;
  const emailBody = [`発注担当者様\n\n以下の商品の発注をお願いします。\n`, ...visibleDrafts.map((line) => {
    const item = itemMap.get(line.item_id)!;
    return `・【${supplierNameFor(item)}】${item.name}　${line.cases}ケース（1ケース ${line.units_per_case}${item.unit_name}）`;
  }), `\nよろしくお願いします。`].join("\n");
  const mailto = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
  async function copyMail() {
    try { await navigator.clipboard.writeText(`${emailSubject}\n\n${emailBody}`); toast.success("メールの内容をコピーしました。"); }
    catch { toast.error("コピーできませんでした。"); }
  }
  async function confirmSent() {
    const ok = await post({ action: "commitSend", expectedRevision: sendRevision, ids: visibleDrafts.map((line) => line.id) }, "到着待ちに移しました。");
    if (ok) { setSendOpen(false); setMailOpened(false); navigateTo("到着待ち"); }
    else if (!pendingRequest.current) { setMailOpened(false); setSendOpen(false); }
  }

  return <><SidebarProvider className="app-shell" data-page={view}>
    <Sidebar collapsible="none" className="sidebar">
      <div className="brand"><div className="brand-mark"><Boxes size={20}/></div><div><strong>STOCKROOM</strong><small>店舗在庫・発注管理</small></div></div>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="メインメニュー">{nav.map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${view === label ? "active" : ""}`} onClick={() => navigateTo(label)}><Icon size={19}/><span>{label}</span>{label === "到着待ち" && pending.length > 0 && <b>{pending.length}</b>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="shop-avatar">店</div><div><strong>店舗管理</strong><small>在庫と発注を確認</small></div></div>
    </Sidebar>
    <main className="workspace">
      <header className="topbar"><div className="mobile-brand">STOCKROOM</div><div className="topbar-right"><span className="today">{dateToday}</span><button className="help-button" onClick={() => setTutorialOpen(true)} aria-label="使い方を開く"><CircleHelp size={18}/><span>使い方</span></button><div className="user-avatar">店</div></div></header>
      <div className="content">
        {retryNeeded && <div className="error-box" role="alert"><p>前の操作の保存結果が未確認です。</p><button className="row-button" disabled={busy} onClick={() => { const p = pendingRequest.current; if (p) void post(JSON.parse(p.signature), "保存結果を確認しました。").then(ok => { if (ok) { setQty(null); setItemForm(null); setSendOpen(false); setMailOpened(false); window.dispatchEvent(new CustomEvent("stockroom:mutation-recovered", { detail: p.body })); } }); }}>保存結果を再確認</button></div>}
        {loaded && (integrityIssues.length>0 || duplicateDrafts.length>0 || invalidStocks.length>0) && <div className="error-box" role="alert"><strong>以前の記録に確認が必要です</strong><p>発注の数量不整合 {integrityIssues.length}件・重複した発注候補 {duplicateDrafts.length}件・在庫の不整合 {invalidStocks.length}件。実在庫と発注内容を確認してください。</p>{duplicateDrafts.length>0 && <p>発注リストの重複行は不要な行を外してください。</p>}</div>}
        {loadError ? <div className="error-box"><strong>データを読み込めませんでした</strong><p>{loadError}</p><button className="row-button" onClick={() => void load()}>再読み込み</button></div> : !loaded ? <div className="loading-box">読み込み中…</div> : <>
          <div className="page-heading"><div><div className="eyebrow">{view === "ホーム" ? "OVERVIEW" : "STOCKROOM"}</div><h1>{view === "ホーム" ? "今日の在庫と発注" : view}</h1><p>{view === "ホーム" ? "発注候補と到着予定をまとめて確認できます。" : view === "発注リスト" ? "必要な品目を確認して、発注担当者へ送ります。" : view === "到着待ち" ? "到着目安と経過日数を確認できます。" : view === "倉庫在庫" ? "ケースとバラで倉庫の在庫を管理します。" : "商品の発注条件を設定します。"}</p></div>{view === "品目設定" && <button className="primary-button" onClick={() => openItem()}><Plus size={18}/>品目を追加</button>}</div>
          {view !== "ホーム" && <div className="supplier-switch" aria-label="発注元で切り替え"><div className="supplier-switch-label"><strong>発注元</strong><span>切り替えると、この画面の品目を絞り込めます</span>{supplierFilter !== "all" && supplierFilter !== "unassigned" && <button className="supplier-rename" onClick={() => openSupplierEditor(data.suppliers.find((supplier) => supplier.id === Number(supplierFilter)))}>選択中の名前を変更</button>}</div><div className="supplier-options"><button className={supplierFilter === "all" ? "selected" : ""} onClick={() => { setSupplierFilter("all"); setManualSelection(""); }}>すべて</button>{data.suppliers.map((supplier) => <button key={supplier.id} className={supplierFilter === String(supplier.id) ? "selected" : ""} onClick={() => { setSupplierFilter(String(supplier.id)); setManualSelection(""); }}>{supplier.name}</button>)}<button className={supplierFilter === "unassigned" ? "selected" : ""} onClick={() => { setSupplierFilter("unassigned"); setManualSelection(""); }}>未設定</button><button className="supplier-add" onClick={() => openSupplierEditor()}><Plus size={15}/>発注元を登録</button></div></div>}

          {view === "ホーム" && <>
            <section className="summary-grid" aria-label="現在の状況"><button className="summary-card accent" onClick={() => navigateTo("発注リスト")}><div className="summary-top"><span>発注が必要</span><ClipboardList size={21}/></div><strong>{candidates.length + drafts.length} <small>品目</small></strong><div className="summary-foot">発注リストを確認 <ArrowUpRight size={17}/></div></button><button className="summary-card" onClick={() => navigateTo("到着待ち")}><div className="summary-top"><span>到着待ち</span><Clock3 size={21}/></div><strong>{pending.length} <small>件</small></strong><div className="summary-foot">{urgent.length ? `うち${urgent.length}件が予定日を超過` : "到着状況を確認"}</div></button><button className="summary-card" onClick={() => navigateTo("倉庫在庫")}><div className="summary-top"><span>倉庫管理品</span><Warehouse size={21}/></div><strong>{warehouseItems.length} <small>品目</small></strong><div className="summary-foot">倉庫在庫を確認</div></button></section>
            <section className="panel"><div className="panel-heading"><div><div className="section-kicker">ORDERS & DELIVERIES</div><h2>発注・到着の状況</h2></div>{candidates.length > 1 && <button className="row-button bulk-add-button" disabled={busy} onClick={() => void addCandidates(candidates)}>{candidates.length}品目を一括追加</button>}</div>{urgent.length + soon.length + candidates.length + drafts.length === 0 ? <Empty title="発注候補や近日の到着予定はありません" detail="発注候補や到着目安が近い品目を、ここに表示します。" /> : <div className="item-list">{urgent.map((line) => <AttentionRow key={`u${line.id}`} item={itemMap.get(line.item_id)!} badge={pendingStatus(line)} detail={`到着目安 ${line.due_date}`} onClick={() => navigateTo("到着待ち")} />)}{soon.map((line) => <AttentionRow key={`s${line.id}`} item={itemMap.get(line.item_id)!} badge={pendingStatus(line)} detail={`到着目安 ${line.due_date}`} onClick={() => navigateTo("到着待ち")} />)}{drafts.map((line) => <AttentionRow key={`d${line.id}`} item={itemMap.get(line.item_id)!} badge={{ label: "送信待ち", tone: "neutral" }} detail={`${line.cases}ケースを依頼予定`} onClick={() => navigateTo("発注リスト")} />)}{candidates.slice(0, 4).map((item) => <AttentionRow key={`c${item.id}`} item={item} badge={{ label: "発注候補", tone: "neutral" }} detail={`倉庫 ${displayUnits(item.warehouse_units, item)}`} onClick={() => navigateTo("発注リスト")} />)}</div>}</section>
            <div className="bottom-grid"><button className="quick-card" onClick={() => navigateTo("発注リスト")}><span className="quick-icon"><Mail size={21}/></span><div><h3>発注リストを送る</h3><p>必要な品目を選び、担当者へまとめて送信。</p></div><ArrowUpRight size={17}/></button><button className="quick-card" onClick={() => navigateTo("倉庫在庫")}><span className="quick-icon"><Warehouse size={21}/></span><div><h3>倉庫から持ち出す</h3><p>ケースとバラの数を入力して在庫を更新。</p></div><ArrowUpRight size={17}/></button></div>
          </>}

          {view === "発注リスト" && <>
            <section className="panel section-panel">
              <div className="panel-heading"><div><div className="section-kicker">READY TO SEND</div><h2>送信する品目 <span className="heading-count">{visibleDrafts.length}</span></h2></div><button className="text-button" onClick={() => setRecipientOpen(true)}><Settings2 size={16}/>送信先を設定</button></div>
              {visibleDrafts.length === 0 ? <Empty title="発注リストは空です" detail="倉庫管理品の候補を追加するか、店舗のみの品を選んでください。" /> : <>
                <div className="draft-tools"><label>品目を探す<input type="search" value={draftSearch} onChange={(event) => setDraftSearch(event.target.value)} placeholder="品目名・発注元で検索" /></label><span>{searchText ? `検索結果 ${matchingDrafts.length} / ${visibleDrafts.length}品目` : `${draftGroups.length}発注元 · ${visibleDrafts.length}品目`}</span></div>
                {searchText && <p className="draft-search-note">検索は表示だけを絞ります。送信対象は発注元で選択中の全{visibleDrafts.length}品目です。</p>}
                {matchingDrafts.length ? <div className="draft-list">{draftGroups.map((group) => <div className="draft-group" key={group.key}>
                  <div className="draft-group-heading"><strong>{group.name}</strong><span>{group.lines.length}品目</span></div>
                  {group.lines.map((line) => { const item = itemMap.get(line.item_id)!; return <div className="draft-row" key={line.id}><div className="item-icon blue"><Boxes size={19}/></div><div className="item-name"><strong>{item.name}</strong><span>{item.kind === "store" ? "店舗のみ" : "倉庫管理"} · 1ケース {line.units_per_case}{item.unit_name} · 到着目安 {item.lead_days}日</span></div><div className="case-control"><button aria-label={`${item.name}を1ケース減らす`} disabled={busy || line.cases <= 1} onClick={() => void post({ action: "draftUpdate", id: line.id, cases: line.cases - 1 })}>−</button><span>{line.cases} ケース</span><button aria-label={`${item.name}を1ケース増やす`} disabled={busy} onClick={() => void post({ action: "draftUpdate", id: line.id, cases: line.cases + 1 })}>＋</button></div><button className="ghost-icon" aria-label={`${item.name}を発注リストから外す`} onClick={() => void post({ action: "draftRemove", id: line.id }, "リストから外しました。")}><Trash2 size={17}/></button></div>; })}
                </div>)}</div> : <Empty title="検索に一致する品目はありません" detail="検索語を変えるか、入力を消してください。" />}
              </>}
              <div className="send-footer"><span>発注元：{selectedSupplierName} · 送信先：{recipient || "未設定"}</span><button className="primary-button" disabled={!visibleDrafts.length || busy} onClick={() => { setSendRevision(data.revision); recipient ? setSendOpen(true) : setRecipientOpen(true); }}><Mail size={17}/>{visibleDrafts.length}品目を確認して送る</button></div>
            </section>
            <section className="panel section-panel"><div className="panel-heading"><div><div className="section-kicker">WAREHOUSE</div><h2>在庫からの発注候補</h2></div>{visibleCandidates.length > 1 && <button className="row-button bulk-add-button" disabled={busy} onClick={() => void addCandidates(visibleCandidates)}>{visibleCandidates.length}品目を一括追加</button>}</div>{visibleCandidates.length ? <div className="item-list">{visibleCandidates.map((item) => <div className="item-row" key={item.id}><div className="item-icon amber"><Warehouse size={19}/></div><div className="item-name"><strong>{item.name} <em className="supplier-pill">{supplierNameFor(item)}</em></strong><span>倉庫在庫 {displayUnits(item.warehouse_units, item)} · 基準 {displayUnits(item.reorder_line_units, item)}</span></div><div className="item-meta"><span className="status neutral">基準を下回っています</span><small>いつも {item.fixed_order_cases}ケース発注</small></div><button className="row-button" disabled={busy} onClick={() => void post({ action: "draftAdd", itemId: item.id }, "発注リストに追加しました。")}>リストに追加</button></div>)}</div> : <Empty title="倉庫からの発注候補はありません" detail="設定した発注ラインを下回ると、ここに表示されます。" />}</section>
            <section className="panel section-panel"><div className="panel-heading"><div><div className="section-kicker">MANUAL ORDER</div><h2>手動で品目を追加</h2></div></div><div className="manual-add"><p>倉庫品は発注基準に達する前でも追加できます。店舗のみの品もここから選べます。</p><div className="manual-controls"><Select value={manualSelection} onValueChange={setManualSelection}><SelectTrigger className="select-wide"><SelectValue placeholder="品目を選択" /></SelectTrigger><SelectContent>{visibleManualItems.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}（{item.kind === "warehouse" ? "倉庫" : "店舗"}）</SelectItem>)}</SelectContent></Select><button className="row-button" disabled={!manualSelection || busy || !visibleManualItems.some((item) => item.id === Number(manualSelection))} onClick={async () => { if (await post({ action: "draftAdd", itemId: Number(manualSelection) }, "発注リストに追加しました。")) setManualSelection(""); }}>追加</button></div>{!visibleManualItems.length && <span className="helper-text">追加できる品目はありません。</span>}</div></section>
          </>}

          {view === "到着待ち" && <>
            <div className="delivery-tabs" role="tablist" aria-label="配達状況">
              <button role="tab" aria-selected={deliveryTab === "waiting"} className={deliveryTab === "waiting" ? "active" : ""} onClick={() => setDeliveryTab("waiting")}>到着待ち <span>{visiblePending.length}</span></button>
              <button role="tab" aria-selected={deliveryTab === "completed"} className={deliveryTab === "completed" ? "active" : ""} onClick={() => { setDeliveryTab("completed"); setDeletedHistoryVisible(false); }}>完了 <span>{visibleHistory.length}</span></button>
            </div>
            {deliveryTab === "waiting" ? <section className="panel section-panel"><div className="panel-heading"><div><div className="section-kicker">PENDING DELIVERY</div><h2>到着待ち <span className="heading-count">{visiblePending.length}</span></h2></div></div>{visiblePending.length ? <div className="pending-list">{visiblePending.map((line) => { const item = historicalItem(line, itemMap.get(line.item_id)!); const status = pendingStatus(line); const orderUnit = { units_per_case: line.units_per_case, unit_name: item.unit_name }; return <div className={`pending-row ${status.tone}`} key={line.id}><div className="pending-main"><div className="item-icon blue"><PackageCheck size={20}/></div><div><strong>{item.name} <em className="supplier-pill">{line.supplier_name ?? supplierNameFor(item)}</em></strong><span>発注 {line.cases}ケース · 受取済み {displayUnits(line.received_units, orderUnit)} · 未着 {displayUnits(remaining(line), orderUnit)}</span></div></div><div className="pending-dates"><span className={`status ${status.tone}`}>{status.label}</span><small>送信 {dateLabel(line.sent_at)} · 目安 {line.due_date}</small>{(pendingCounts.get(line.item_id) ?? 0) > 1 && <small>同じ品目の別発注も到着待ちです</small>}<button className="history-link" onClick={() => setHistoryLine(line)}>履歴を見る</button></div><div className="pending-actions"><button className="row-button strong" onClick={() => openQty("receive", item, line)}>届いた分を登録</button><button className="subtle-button" onClick={() => setCancelLine(line)}>残りを取消</button>{line.received_units > 0 && <button className="subtle-button" disabled={busy} onClick={() => setUndoLine(line)}>受取を取り消す</button>}</div></div>; })}</div> : <Empty title="到着待ちはありません" detail="発注リストを送ると、到着目安をここで確認できます。" />}</section>
            : <section className="panel section-panel">
              <div className="panel-heading completed-heading"><div><div className="section-kicker">COMPLETED</div><h2>{deletedHistoryVisible ? "削除済みの履歴" : "完了した発注"} <span className="heading-count">{deletedHistoryVisible ? visibleDeletedHistory.length : visibleHistory.length}</span></h2><p className="field-note">全数受取または残数取消から14日後、受取履歴を含めて自動削除されます。</p></div><div className="completed-toolbar">{!deletedHistoryVisible && visibleHistory.length > 0 && <button className="row-button" disabled={busy} onClick={() => setBulkDeleteLines(visibleHistory)}>表示中の履歴を一括削除</button>}{(visibleDeletedHistory.length > 0 || deletedHistoryVisible) && <button className="row-button" onClick={() => setDeletedHistoryVisible((value) => !value)}>{deletedHistoryVisible ? "完了履歴に戻る" : `削除済みを見る（${visibleDeletedHistory.length}）`}</button>}</div></div>
              {(deletedHistoryVisible ? visibleDeletedHistory : visibleHistory).length ? <div className="item-list">{(deletedHistoryVisible ? visibleDeletedHistory : visibleHistory).map((line) => { const item = historicalItem(line, itemMap.get(line.item_id)!); return <CompletedHistoryRow key={line.id} line={line} item={item} supplierName={line.supplier_name ?? supplierNameFor(item)} busy={busy} deleted={deletedHistoryVisible} onHistory={() => setHistoryLine(line)} onRestore={() => setRestoreLine(line)} onDelete={() => setDeleteLine(line)} onShow={() => void post({ action: "showCompleted", id: line.id }, "完了履歴に戻しました。")}/>; })}</div> : <Empty title={deletedHistoryVisible ? "削除済みの履歴はありません" : "完了した発注はありません"} detail={deletedHistoryVisible ? "削除した履歴はここから戻せます。" : "納品の登録や残数の取消をすると、ここに残ります。"} />}
            </section>}
          </>}

          {view === "倉庫在庫" && <section className="panel section-panel"><div className="panel-heading"><div><div className="section-kicker">WAREHOUSE STOCK</div><h2>倉庫在庫 <span className="heading-count">{visibleWarehouseItems.length}</span></h2></div><div className="warehouse-header-actions"><VoiceWithdraw items={activeItems.filter(item => item.kind === "warehouse")} suppliers={data.suppliers} busy={busy} post={post}/><button className="row-button print-button" onClick={printInventoryReport}><Printer size={16}/>全品目をA4印刷</button></div></div>{visibleWarehouseItems.length ? <div className="item-list">{visibleWarehouseItems.map((item) => <div className={`item-row stock-row ${expandedStockId === item.id ? "expanded" : ""}`} key={item.id}><div className="item-icon blue"><Warehouse size={19}/></div><div className="item-name"><strong>{item.name} <em className="supplier-pill">{supplierNameFor(item)}</em></strong><span>1ケース {item.units_per_case}{item.unit_name}</span></div><div className="stock-amount">{displayUnits(item.warehouse_units, item)}</div><button className="stock-toggle" aria-expanded={expandedStockId === item.id} aria-label={`${item.name}の操作を表示`} onClick={() => setExpandedStockId(expandedStockId === item.id ? null : item.id)}>操作</button><div className="stock-actions"><button className="row-button strong" onClick={() => openQty("withdraw", item)}>持ち出す</button><button className="subtle-button" onClick={() => openQty("setStock", item)}>実数に合わせる</button></div></div>)}</div> : <Empty title="倉庫管理品はまだありません" detail="品目を追加して、ケースの入数と初期在庫を設定してください。" />}</section>}

          {view === "品目設定" && <section className="panel section-panel"><div className="panel-heading"><div><div className="section-kicker">ITEM SETTINGS</div><h2>登録品目 <span className="heading-count">{visibleItems.length}</span></h2></div><button className="text-button" onClick={() => setRecipientOpen(true)}><Mail size={16}/>送信先を設定</button></div>{visibleItems.length ? <div className="item-list">{visibleItems.map((item) => <div className="item-row setting-row" key={item.id}><div className={`item-icon ${item.kind === "warehouse" ? "blue" : "violet"}`}>{item.kind === "warehouse" ? <Warehouse size={19}/> : <Boxes size={19}/>}</div><div className="item-name"><strong>{item.name} <em className="supplier-pill">{supplierNameFor(item)}</em></strong><span>{item.kind === "warehouse" ? `倉庫管理 · 発注ライン ${displayUnits(item.reorder_line_units, item)}` : "店舗のみ · 目視で判断"}</span></div><div className="setting-meta">毎回 {item.fixed_order_cases}ケース · 約{item.lead_days}日</div><button className="row-button" onClick={() => openItem(item)}>編集</button><button className="ghost-icon" aria-label={`${item.name}を登録から外す`} onClick={() => setArchiveItem(item)}><Trash2 size={17}/></button></div>)}</div> : <Empty title={supplierFilter === "all" ? "品目はまだ登録されていません" : `${selectedSupplierName}の品目はありません`} detail="品目を追加するか、既存の品目の発注元を設定してください。" />}</section>}
        </>}
      </div>
      <nav className="mobile-nav" aria-label="モバイルメニュー">{nav.map(({ label, icon: Icon }) => <button className={view === label ? "active" : ""} key={label} onClick={() => navigateTo(label)}><Icon size={20}/><span>{label}</span></button>)}</nav>
    </main>
    <Toaster position="bottom-center" richColors duration={2500} />

    <Dialog open={tutorialOpen} onOpenChange={setTutorialOpen}><DialogContent className="form-dialog tutorial-dialog"><DialogHeader><DialogTitle>STOCKROOMの使い方</DialogTitle><DialogDescription>発注候補が出る条件と、毎日の操作をまとめました。</DialogDescription></DialogHeader><div className="tutorial-content"><section className="tutorial-step"><span>01</span><div><h3>品目と発注条件を登録</h3><p>発注元（例：イオンのネットスーパー、米屋）を登録し、各品目に割り当てます。1ケースの入数、毎回の発注ケース数、到着までの日数も決めます。倉庫管理品は、倉庫在庫と発注候補に出す基準を入力します。</p></div></section><section className="tutorial-example"><strong>しょうゆヌードルの例</strong><p>倉庫在庫が<b>2個</b>、発注候補に出す基準が<b>3個</b>なら、2個は3個未満なので候補に表示されます。到着待ちの発注がある間は重複して候補に出しません。</p><p>「毎回の発注ケース数」が3なら、候補に追加したときは3ケースを提案します。</p></section><section className="tutorial-step"><span>02</span><div><h3>倉庫から持ち出したら入力</h3><p>「倉庫在庫」から持ち出したケース数とバラ数を入力します。倉庫在庫が減り、設定した基準を下回ると候補が自動で表示されます。店舗で使った分は入力しません。</p></div></section><section className="tutorial-step"><span>03</span><div><h3>発注リストを担当者へ送る</h3><p>候補を発注リストに追加し、ケース数を確認してメールを送ります。<b>候補に出るだけでは、メールは送信されません。</b> 倉庫品は基準前でも、店舗のみの品と同じく手動でリストに追加できます。</p></div></section><section className="tutorial-step"><span>04</span><div><h3>届いたら登録</h3><p>到着待ちから届いた数量を登録します。一部だけ届いた場合は残りを表示し続け、欠品なら残数を取り消せます。完了した発注は「完了」タブから受取と残数取消の記録をすべて取り消し、未受取の状態に戻せます。到着待ちで一部だけ受け取った場合も、受取記録を取り消せます。到着目安の前日から黄色、過ぎると赤色になります。</p></div></section></div><DialogFooter><button className="primary-button" onClick={() => setTutorialOpen(false)}>閉じる</button></DialogFooter></DialogContent></Dialog>

    <Dialog open={supplierOpen} onOpenChange={setSupplierOpen}><DialogContent className="small-dialog"><DialogHeader><DialogTitle>{supplierEditId ? "発注元の名前を変更" : "発注元を登録"}</DialogTitle><DialogDescription>{supplierEditId ? "この発注元に登録した品目や発注リストはそのまま残ります。" : "発注元を登録してから品目を割り当てられます。"}</DialogDescription></DialogHeader><form onSubmit={async (event) => { event.preventDefault(); const editing = supplierEditId !== null; if (await post({ action: editing ? "renameSupplier" : "saveSupplier", id: supplierEditId, name: supplierName }, editing ? "発注元の名前を変更しました。" : "発注元を登録しました。")) { setSupplierName(""); setSupplierEditId(null); setSupplierOpen(false); } }}><label className="field">発注元の名前<input required maxLength={80} value={supplierName} onChange={(event) => setSupplierName(event.target.value)} placeholder="例：イオン" /></label><DialogFooter><button type="button" className="row-button" onClick={() => setSupplierOpen(false)}>閉じる</button><button type="submit" className="primary-button" disabled={busy}>{supplierEditId ? "変更を保存" : "登録する"}</button></DialogFooter></form></DialogContent></Dialog>

    <Dialog open={!!itemForm} onOpenChange={(open) => !open && setItemForm(null)}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>{itemForm?.id ? "品目を編集" : "品目を追加"}</DialogTitle><DialogDescription>発注元、発注方法と到着までの日数を設定します。</DialogDescription></DialogHeader>{itemForm && <form className="form-grid" onSubmit={(event) => { event.preventDefault(); void saveItem(); }}><label className="field full">品目名<input required autoFocus value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} placeholder="例：オリーブオイル" /></label><div className="field full">発注元<div className="supplier-field"><Select value={itemForm.supplierId ? String(itemForm.supplierId) : "unassigned"} onValueChange={(value) => setItemForm({ ...itemForm, supplierId: value === "unassigned" ? null : Number(value) })}><SelectTrigger className="select-wide"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unassigned">未設定</SelectItem>{data.suppliers.map((supplier) => <SelectItem key={supplier.id} value={String(supplier.id)}>{supplier.name}</SelectItem>)}</SelectContent></Select><button type="button" className="row-button" onClick={() => openSupplierEditor()}><Plus size={15}/>新規</button></div></div><div className="field full">管理方法<Select value={itemForm.kind} onValueChange={(kind) => setItemForm({ ...itemForm, kind: kind as ItemForm["kind"] })}><SelectTrigger className="select-wide"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="warehouse">倉庫管理</SelectItem><SelectItem value="store">店舗のみ（目視で発注）</SelectItem></SelectContent></Select></div><label className="field">1ケースの入数<input required type="number" min="1" value={itemForm.unitsPerCase} onChange={(e) => setItemForm({ ...itemForm, unitsPerCase: Number(e.target.value) })} /></label><label className="field">バラの単位<input required value={itemForm.unitName} onChange={(e) => setItemForm({ ...itemForm, unitName: e.target.value })} placeholder="本・個・袋など" /></label><label className="field">毎回の発注ケース数<input required type="number" min="1" value={itemForm.fixedOrderCases} onChange={(e) => setItemForm({ ...itemForm, fixedOrderCases: Number(e.target.value) })} /></label><label className="field">到着までの日数<input required type="number" min="0" value={itemForm.leadDays} onChange={(e) => setItemForm({ ...itemForm, leadDays: Number(e.target.value) })} /></label>{itemForm.kind === "warehouse" && <><label className="field">発注候補に出す基準（バラの個数）<input required type="number" min="1" value={itemForm.reorderLineUnits} onChange={(e) => setItemForm({ ...itemForm, reorderLineUnits: Number(e.target.value) })} /></label>{!itemForm.id && <label className="field full">現在の倉庫在庫（バラ換算）<input required type="number" min="0" value={itemForm.warehouseUnits} onChange={(e) => setItemForm({ ...itemForm, warehouseUnits: Number(e.target.value) })} /></label>}{itemForm.id && itemMap.get(itemForm.id) && <div className="warehouse-stock-link full"><div><strong>現在の倉庫在庫</strong><span>{displayUnits(formWarehouseUnits, itemMap.get(itemForm.id)!)}（バラ換算 {formWarehouseUnits}{itemMap.get(itemForm.id)!.unit_name}）</span></div><button type="button" className="row-button" onClick={() => { const item = itemMap.get(itemForm.id!); if (item) { setItemForm(null); openQty("setStock", item); } }}>実数を変更</button></div>}<div className={`reorder-preview full ${formBelowLine ? "ready" : ""}`}><div className="reorder-preview-title"><strong>いまの発注判定</strong><span>{formBelowLine ? "発注候補に出ます" : formAwaitingDelivery ? "到着待ちのため候補に出ません" : formAlreadyListed ? "発注リストに追加済みです" : "まだ発注候補に出ません"}</span></div><p>現在の倉庫在庫 <b>{formWarehouseUnits}{itemForm.unitName}</b></p><p className="reorder-preview-rule">倉庫在庫が基準の {itemForm.reorderLineUnits}{itemForm.unitName} <strong>未満</strong>になると発注候補に表示されます。到着待ちや発注リストに同じ品目がある間は表示しません。</p>{itemForm.reorderLineUnits === 0 && <p className="reorder-preview-alert">基準が0のままだと、発注候補には出ません。</p>}</div><details className="field-help full"><summary>発注候補に出す基準の決め方</summary><p>例：倉庫在庫が2個になったら発注したい場合は、基準を3個にします。倉庫2個は3個未満なので候補に表示し、倉庫3個なら表示しません。</p><p>候補に出てもメールは自動送信されません。発注リストに追加して、担当者へ送ります。</p></details></>}<DialogFooter className="full"><button type="button" className="row-button" onClick={() => setItemForm(null)}>閉じる</button><button type="submit" className="primary-button" disabled={busy}>{busy ? "保存中…" : "保存する"}</button></DialogFooter></form>}</DialogContent></Dialog>

    <Dialog open={!!qty} onOpenChange={(open) => !open && setQty(null)}><DialogContent className="form-dialog small-dialog"><DialogHeader><DialogTitle>{qty?.kind === "receive" ? "届いた分を登録" : qty?.kind === "withdraw" ? "倉庫から持ち出す" : "倉庫の実数に合わせる"}</DialogTitle><DialogDescription>{qty?.item.name}{qty?.kind === "receive" && qty.line ? ` · 残り ${displayUnits(remaining(qty.line), { units_per_case: qty.line.units_per_case, unit_name: qty.item.unit_name })}` : ""}</DialogDescription></DialogHeader>{qty && <form onSubmit={(e) => { e.preventDefault(); void saveQty(); }}><div className="qty-grid"><label className="field">ケース<input required type="number" min="0" value={qtyCases} onChange={(e) => setQtyCases(Number(e.target.value))} /></label><label className="field">バラ（{qty.item.unit_name}）<input required type="number" min="0" max={qtyPerCase - 1} value={qtyLoose} onChange={(e) => setQtyLoose(Number(e.target.value))} /></label></div><p className="field-note">1ケース＝{qtyPerCase}{qty.item.unit_name}{qty.kind === "setStock" ? "。現在の倉庫在庫を入力した数に置き換えます。" : ""}</p><DialogFooter><button type="button" className="row-button" onClick={() => setQty(null)}>閉じる</button><button type="submit" className="primary-button" disabled={busy}>{busy ? "保存中…" : "登録する"}</button></DialogFooter></form>}</DialogContent></Dialog>

    <Dialog open={recipientOpen} onOpenChange={setRecipientOpen}><DialogContent className="small-dialog"><DialogHeader><DialogTitle>発注担当者の送信先</DialogTitle><DialogDescription>発注依頼を送るメールアドレスを登録します。</DialogDescription></DialogHeader><form onSubmit={async (e) => { e.preventDefault(); if (await post({ action: "saveRecipient", email: recipientEmail }, "送信先を保存しました。")) setRecipientOpen(false); }}><label className="field">メールアドレス<input type="email" required value={recipientEmail} onChange={(e) => setRecipientEmail(e.target.value)} placeholder="staff@example.com" /></label><DialogFooter><button type="button" className="row-button" onClick={() => setRecipientOpen(false)}>閉じる</button><button type="submit" className="primary-button" disabled={busy}>保存する</button></DialogFooter></form></DialogContent></Dialog>

    <Dialog open={sendOpen} onOpenChange={(open) => { setSendOpen(open); if (!open) setMailOpened(false); }}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>発注依頼を確認</DialogTitle><DialogDescription>送信先：{recipient}</DialogDescription></DialogHeader><div className="email-preview"><strong>{emailSubject}</strong><pre>{emailBody}</pre></div><div className="send-steps"><button type="button" className="row-button" onClick={() => void copyMail()}><Copy size={16}/>内容をコピー</button><a className="primary-button" href={mailto} onClick={() => setMailOpened(true)}><Mail size={17}/>メールアプリで送る</a></div>{mailOpened && <div className="confirm-send"><p>メールアプリで送信できたら、到着待ちに記録してください。</p><button className="primary-button" disabled={busy} onClick={() => void confirmSent()}><Check size={17}/>送信したので記録する</button></div>}</DialogContent></Dialog>

    <AlertDialog open={!!cancelLine} onOpenChange={(open) => !open && setCancelLine(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>残りの注文を取り消しますか？</AlertDialogTitle><AlertDialogDescription>{cancelLine && itemMap.has(cancelLine.item_id) ? `${itemMap.get(cancelLine.item_id)!.name}の残り ${displayUnits(remaining(cancelLine), { units_per_case: cancelLine.units_per_case, unit_name: cancelLine.unit_name_at_order ?? itemMap.get(cancelLine.item_id)!.unit_name })}を到着待ちから外します。受取済みの記録は残ります。担当者への通知は送りません。` : ""}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>戻る</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => { if (cancelLine) void post({ action: "cancelRemaining", id: cancelLine.id }, "残数を取り消しました。"); setCancelLine(null); }}>残りを取り消す</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <AlertDialog open={!!undoLine} onOpenChange={(open) => !open && setUndoLine(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>受取記録を取り消しますか？</AlertDialogTitle><AlertDialogDescription>{undoLine && itemMap.has(undoLine.item_id) ? `${itemMap.get(undoLine.item_id)!.name}で登録した受取 ${displayUnits(undoLine.received_units, { units_per_case: undoLine.units_per_case, unit_name: itemMap.get(undoLine.item_id)!.unit_name })}をすべて取り消し、発注した全数を未着に戻します。倉庫管理品は受取分を倉庫在庫から差し引きます（受取後に在庫が変わっている場合は取り消せません）。` : ""}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>やめる</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={() => { const line = undoLine; setUndoLine(null); if (line) void post({ action: "undoReceipts", id: line.id }, "受取記録を取り消しました。"); }}>受取を取り消す</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <Dialog open={!!historyLine} onOpenChange={(open) => !open && setHistoryLine(null)}><DialogContent className="small-dialog"><DialogHeader><DialogTitle>受取・修正履歴</DialogTitle><DialogDescription>{historyLine && itemMap.has(historyLine.item_id) ? `${historyLine.item_name ?? itemMap.get(historyLine.item_id)!.name} · 発注 ${historyLine.cases}ケース` : ""}</DialogDescription></DialogHeader><div className="order-history">{historyLine && itemMap.has(historyLine.item_id) && historyLineEvents.length ? historyLineEvents.map((event) => { const item = historicalItem(historyLine,itemMap.get(historyLine.item_id)!); return <div className="order-history-row" key={event.id}><time>{dateTimeLabel(event.created_at)}</time><strong>{orderEventText(event, historyLine, item)}</strong>{event.warehouse_delta !== 0 && <small>倉庫在庫 {event.warehouse_delta > 0 ? "+" : "−"}{displayUnits(Math.abs(event.warehouse_delta), item)}</small>}</div>; }) : <p className="history-empty">この機能を追加する前の操作は履歴に残っていません。</p>}</div><DialogFooter><button className="row-button" onClick={() => setHistoryLine(null)}>閉じる</button></DialogFooter></DialogContent></Dialog>
    <AlertDialog open={!!restoreLine} onOpenChange={(open) => !open && setRestoreLine(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>到着待ちに戻しますか？</AlertDialogTitle><AlertDialogDescription>この発注の受取と残数取消の記録をすべて取り消し、発注した全数を未着に戻します。発注数は変わりません。倉庫管理品は受取済み数量を倉庫在庫から差し引きます（受取後に在庫が変わっている場合は取り消せません）。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>やめる</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={() => { const line = restoreLine; setRestoreLine(null); if (line) void post({ action: "restoreCompletion", id: line.id }, "到着待ちに戻しました。").then((ok) => { if (ok) setDeliveryTab("waiting"); }); }}>到着待ちへ戻す</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <AlertDialog open={!!deleteLine} onOpenChange={(open) => !open && setDeleteLine(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>この完了履歴を削除しますか？</AlertDialogTitle><AlertDialogDescription>{deleteLine && itemMap.has(deleteLine.item_id) ? `${itemMap.get(deleteLine.item_id)!.name} · ${deleteLine.cases}ケース · 発注日 ${dateLabel(deleteLine.sent_at)} を完了一覧から外します。在庫数は変わりません。完了から14日以内は削除済み一覧から戻せます。` : ""}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>やめる</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy} onClick={() => { const line = deleteLine; setDeleteLine(null); if (line) void post({ action: "hideCompleted", id: line.id }, "完了履歴を削除しました。"); }}>履歴を削除</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <AlertDialog open={!!bulkDeleteLines} onOpenChange={(open) => !open && setBulkDeleteLines(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>完了履歴をまとめて削除しますか？</AlertDialogTitle><AlertDialogDescription>表示中の完了履歴 {bulkDeleteLines?.length ?? 0}件を一覧から外します。到着待ちや発注リスト、在庫数は変わりません。完了から14日以内は「削除済み」から戻せます。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>やめる</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy} onClick={() => { const lines = bulkDeleteLines; setBulkDeleteLines(null); if (lines?.length) void post({ action: "bulkHideCompleted", ids: lines.map((line) => line.id) }, "完了履歴をまとめて削除しました。"); }}>まとめて削除</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <AlertDialog open={!!archiveItem} onOpenChange={(open) => !open && setArchiveItem(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>品目を登録から外しますか？</AlertDialogTitle><AlertDialogDescription>{archiveItem?.name}を一覧から外します。過去の発注記録は残ります。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>戻る</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => { if (archiveItem) void post({ action: "archiveItem", id: archiveItem.id }, "品目を登録から外しました。"); setArchiveItem(null); }}>登録から外す</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </SidebarProvider><PrintReport items={activeItems} lines={data.lines} suppliers={data.suppliers} printedAt={printGeneratedAt}/></>;
}

function Empty({ title, detail }: { title: string; detail: string }) { return <div className="empty-state"><div className="empty-icon"><Boxes size={24}/></div><strong>{title}</strong><p>{detail}</p></div>; }
function AttentionRow({ item, badge, detail, onClick }: { item: Item; badge: { label: string; tone: string }; detail: string; onClick: () => void }) { return <div className="item-row"><div className={`item-icon ${item.kind === "store" ? "violet" : "blue"}`}>{item.kind === "store" ? <Boxes size={19}/> : <Warehouse size={19}/>}</div><div className="item-name"><strong>{item.name}</strong><span>{item.kind === "store" ? "店舗のみ" : `倉庫管理 · 1ケース ${item.units_per_case}${item.unit_name}`}</span></div><div className="item-meta"><span className={`status ${badge.tone}`}>{badge.label}</span><small>{detail}</small></div><button className="row-button" onClick={onClick}>確認 <ArrowRight size={14}/></button></div>; }
function CompletedHistoryRow({ line, item, supplierName, busy, deleted, onHistory, onRestore, onDelete, onShow }: { line: Line; item: Item; supplierName: string; busy: boolean; deleted: boolean; onHistory: () => void; onRestore: () => void; onDelete: () => void; onShow: () => void }) {
  const orderUnit = { units_per_case: line.units_per_case, unit_name: item.unit_name };
  return <div className="item-row history-row">
    <div className="item-icon blue"><Check size={18}/></div>
    <div className="item-name"><strong>{item.name} <em className="supplier-pill">{supplierName}</em></strong><span>送信 {dateLabel(line.sent_at)} · {line.cases}ケース依頼</span></div>
    <div className="item-meta"><span className="status neutral">{line.cancelled_units ? "残数を取消" : "納品完了"}</span><small>受取 {displayUnits(line.received_units, orderUnit)}</small><button className="history-link" onClick={onHistory}>履歴を見る</button></div>
    <div className="completed-actions">{deleted ? <button className="row-button" disabled={busy} onClick={onShow}>履歴を戻す</button> : <><button className="row-button" disabled={(!line.last_closed_action && line.received_units <= 0 && line.cancelled_units <= 0) || busy} onClick={onRestore}>到着待ちへ戻す</button><DropdownMenu><DropdownMenuTrigger asChild><button className="row-button history-more" disabled={busy} aria-label={`${item.name}のその他の操作`}><MoreHorizontal size={17}/></button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem variant="destructive" onSelect={onDelete}><Trash2 size={16}/>履歴を削除</DropdownMenuItem></DropdownMenuContent></DropdownMenu></>}</div>
  </div>;
}
