type Item = {
  id: number; name: string; supplier_id: number | null; kind: "warehouse" | "store";
  unit_name: string; units_per_case: number; warehouse_units: number; fixed_order_cases: number;
};
type Line = {
  id: number; item_id: number; cases: number; units_per_case: number;
  received_units: number; cancelled_units: number; status: "draft" | "sent" | "closed";
  sent_at: string | null; hidden_at: string | null;
};
type Supplier = { id: number; name: string };

function shortDate(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" }) : "—";
}
function printedDate(iso: string) {
  return new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
function stockQuantity(item: Item) {
  const perCase = Math.max(1, item.units_per_case);
  const cases = Math.floor(item.warehouse_units / perCase);
  const loose = item.warehouse_units % perCase;
  const detail = cases > 0
    ? `${cases}ケース${loose ? `＋${loose}${item.unit_name}` : ""}`
    : loose ? `バラ${loose}${item.unit_name}` : "0ケース";
  return `${item.warehouse_units}${item.unit_name}（${detail}）`;
}
function orderStatus(line: Line) {
  if (line.status === "draft") return "発注中（送信待ち）";
  if (line.status === "sent") return line.received_units > 0 ? "一部受取・残り待ち" : "到着待ち";
  if (line.cancelled_units > 0) return line.received_units > 0 ? "一部受取・残り取消" : "未着分取消";
  return line.received_units >= line.cases * line.units_per_case ? "全数受取済み" : "完了";
}
function orderTone(line: Line) {
  if (line.status === "draft") return "ordering";
  if (line.status === "sent") return "waiting";
  return line.cancelled_units > 0 ? "cancelled" : "received";
}

export function PrintReport({ items, lines, suppliers, printedAt }: { items: Item[]; lines: Line[]; suppliers: Supplier[]; printedAt: string }) {
  const supplierNames = new Map(suppliers.map((supplier) => [supplier.id, supplier.name]));
  const latestByItem = new Map<number, Line>();
  const activeByItem = new Map<number, Line[]>();
  for (const line of lines) {
    if (line.hidden_at) continue;
    if (line.status !== "closed") {
      const active = activeByItem.get(line.item_id) ?? [];
      active.push(line);
      activeByItem.set(line.item_id, active);
    }
    if (line.status === "draft") continue;
    const previous = latestByItem.get(line.item_id);
    if (!previous || (line.sent_at ?? "").localeCompare(previous.sent_at ?? "") > 0 || (line.sent_at === previous.sent_at && line.id > previous.id)) {
      latestByItem.set(line.item_id, line);
    }
  }
  const groups = Array.from(items.reduce((map, item) => {
    const key = String(item.supplier_id ?? "unassigned");
    if (!map.has(key)) map.set(key, { key, name: supplierNames.get(item.supplier_id ?? -1) ?? "発注元未設定", items: [] as Item[] });
    map.get(key)!.items.push(item);
    return map;
  }, new Map<string, { key: string; name: string; items: Item[] }>()).values()).sort((a, b) => a.key === "unassigned" ? 1 : b.key === "unassigned" ? -1 : a.name.localeCompare(b.name, "ja"));

  return <div className="print-report">
    <header className="print-report-header"><h1>在庫・最終発注一覧</h1><p>{items.length}品目 · 印刷 {printedDate(printedAt)}</p></header>
    {groups.map((group) => <table className="print-supplier-table" key={group.key}>
      <colgroup><col className="print-col-item"/><col className="print-col-setting"/><col className="print-col-stock"/><col className="print-col-order"/><col className="print-col-status"/></colgroup>
      <thead><tr className="print-supplier-heading"><th colSpan={5}>{group.name} <span>{group.items.length}品目</span></th></tr><tr><th>品目</th><th>設定数<small className="print-column-note">毎回の発注数</small></th><th>現在の倉庫在庫</th><th>直近の発注（数・日付）</th><th>発注の状態</th></tr></thead>
      <tbody>{group.items.sort((a, b) => a.name.localeCompare(b.name, "ja")).map((item) => {
        const latest = latestByItem.get(item.id);
        const statuses = activeByItem.get(item.id) ?? (latest ? [latest] : []);
        return <tr className="print-item-row" key={item.id}><td>{item.name}</td><td>{item.fixed_order_cases}ケース</td><td>{item.kind === "warehouse" ? stockQuantity(item) : "対象外"}</td><td>{latest ? `${latest.cases}ケース · ${shortDate(latest.sent_at)}` : "—"}</td><td>{statuses.length ? statuses.map((line) => <span className={`print-status ${orderTone(line)}`} key={line.id}>{orderStatus(line)}{line.status !== "closed" && <small>{line.cases}ケース{line.status === "sent" ? ` · ${shortDate(line.sent_at)}` : ""}</small>}</span>) : <span className="print-status cancelled">保存中の履歴なし</span>}</td></tr>;
      })}</tbody>
    </table>)}
    {!groups.length && <p>印刷する品目はありません。</p>}
  </div>;
}
