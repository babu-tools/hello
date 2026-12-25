import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";
import { mutation, ConflictError, InputError } from "@/lib/mutations";
import { bulkWithdraw } from "@/lib/bulk-withdraw";

export const dynamic = "force-dynamic";

type ItemRow = {
  id: number; name: string; supplier_id: number | null; kind: "warehouse" | "store"; unit_name: string; active: number;
  units_per_case: number; store_base_units: number; reorder_line_units: number;
  fixed_order_cases: number; lead_days: number; warehouse_units: number; inventory_revision: number;
};
type LineRow = {
  id: number; item_id: number; batch_id: string | null; cases: number;
  units_per_case: number; received_units: number; cancelled_units: number;
  status: "draft" | "sent" | "closed"; sent_at: string | null; due_date: string | null;
  hidden_at: string | null; inventory_revision_at_receipt: number | null;
  last_closed_action: "receive" | "cancel" | null; last_closed_units: number; last_closed_stock_credited: number;
};
type OrderEvent = {
  id: number; order_line_id: number; event_type: "receive" | "cancel_remaining" | "undo_receipts" | "restore_completion";
  received_delta: number; cancelled_delta: number; warehouse_delta: number; created_at: string;
};

function db() {
  if (!env.DB) throw new Error("在庫データに接続できません。");
  return env.DB;
}
function int(value: unknown, min = 0, max = 1000000) {
  if (typeof value !== "number") throw new InputError("数量を確認してください。");
  const n = value;
  if (!Number.isInteger(n) || n < min || n > max) throw new InputError("数量を確認してください。");
  return n;
}
function str(value: unknown, max = 100) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new InputError("入力内容を確認してください。");
  return value.trim();
}
async function snapshotOrders(database: D1Database) {
  await database.prepare("UPDATE order_lines SET item_name=(SELECT name FROM items WHERE id=order_lines.item_id),unit_name_at_order=(SELECT unit_name FROM items WHERE id=order_lines.item_id),supplier_id_at_order=(SELECT supplier_id FROM items WHERE id=order_lines.item_id),supplier_name=COALESCE((SELECT s.name FROM items i LEFT JOIN suppliers s ON s.id=i.supplier_id WHERE i.id=order_lines.item_id),'発注元未設定') WHERE status<>'draft' AND item_name IS NULL").run();
}
function validateLine(line: LineRow) {
  const total = line.cases * line.units_per_case;
  if (![line.cases,line.units_per_case,line.received_units,line.cancelled_units,total].every(Number.isSafeInteger) || line.cases <= 0 || line.units_per_case <= 0 || line.received_units < 0 || line.cancelled_units < 0 || line.received_units + line.cancelled_units > total || (line.status === "sent" && line.received_units + line.cancelled_units >= total) || (line.status === "closed" && line.received_units + line.cancelled_units !== total)) throw new InputError("この発注には数量の不整合があります。記録を確認してから訂正してください。");
}
function now() { return new Date().toISOString(); }
function orderEvent(database: D1Database, lineId: number, type: OrderEvent["event_type"], receivedDelta: number, cancelledDelta: number, warehouseDelta: number, stamp: string) {
  return database.prepare("INSERT INTO order_events (order_line_id,event_type,received_delta,cancelled_delta,warehouse_delta,created_at) VALUES (?,?,?,?,?,?)")
    .bind(lineId, type, receivedDelta, cancelledDelta, warehouseDelta, stamp);
}
function jstDate(date: Date) { return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date); }
function responseError(error: unknown) {
  console.error("Inventory API failure", error instanceof Error ? error.message : String(error), error instanceof Error && error.cause instanceof Error ? error.cause.message : "");
  return NextResponse.json({ error: error instanceof InputError || error instanceof ConflictError ? error.message : "保存結果を確認できませんでした。同じ操作を再確認してください。" }, { status: error instanceof ConflictError ? 409 : error instanceof InputError || error instanceof SyntaxError ? 400 : 503 });
}

export async function GET() {
  try {
    // History maintenance runs separately; a read never deletes records.
    const [items, lines, events, settings, suppliers] = await db().batch([
      db().prepare("SELECT id,name,supplier_id,kind,unit_name,units_per_case,store_base_units,reorder_line_units,fixed_order_cases,lead_days,warehouse_units,inventory_revision,active FROM items ORDER BY active DESC,name"),
      db().prepare("SELECT id,item_id,batch_id,cases,units_per_case,received_units,cancelled_units,status,last_closed_action,last_closed_units,last_closed_stock_credited,sent_at,due_date,hidden_at,item_name,supplier_name,supplier_id_at_order,unit_name_at_order,inventory_revision_at_receipt FROM order_lines ORDER BY id DESC"),
      db().prepare("SELECT id,order_line_id,event_type,received_delta,cancelled_delta,warehouse_delta,created_at FROM order_events ORDER BY id DESC"),
      db().prepare("SELECT key,value FROM settings"),
      db().prepare("SELECT id,name FROM suppliers ORDER BY name"),
    ]);
    return NextResponse.json({ revision: Number((settings.results as {key:string;value:string}[]).find(s => s.key === "data_revision")?.value ?? 0), items: items.results, lines: lines.results, events: events.results, suppliers: suppliers.results, settings: Object.fromEntries((settings.results as {key:string;value:string}[]).filter(s => s.key !== "data_revision").map((s) => [s.key, s.value])) });
  } catch (error) {
    responseError(error);
    return NextResponse.json({ error: "在庫データを読み込めませんでした。しばらくしてから再読み込みしてください。" }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const origin = request.headers.get("origin");
    if (origin && new URL(origin).origin !== request.nextUrl.origin) return NextResponse.json({ error: "この操作は許可されていません。" }, { status: 403 });
    const body = await request.json() as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new InputError("操作を確認してください。");
    const operation = await mutation(db(), body);
    if (operation.duplicate) return NextResponse.json({ ok: true });
    const database = operation.database;
    const action = body.action;
    const stamp = now();
    if (action === "withdrawMany") {
      await bulkWithdraw(database, body, stamp);
    } else if (action === "renameSupplier") {
      const id = int(body.id, 1);
      const name = str(body.name, 80);
      if (!await database.prepare("SELECT id FROM suppliers WHERE id=?").bind(id).first()) throw new InputError("発注元が見つかりません。");
      if (await database.prepare("SELECT id FROM suppliers WHERE lower(name)=lower(?) AND id<>?").bind(name, id).first()) throw new InputError("同じ名前の発注元が登録されています。");
      await snapshotOrders(database);
      const result = await database.prepare("UPDATE suppliers SET name=? WHERE id=?").bind(name, id).run();
      if (!result.meta.changes) throw new InputError("発注元が見つかりません。");
    } else if (action === "saveSupplier") {
      const name = str(body.name, 80);
      if (await database.prepare("SELECT id FROM suppliers WHERE lower(name)=lower(?)").bind(name).first()) throw new InputError("同じ名前の発注元が登録されています。");
      await database.prepare("INSERT INTO suppliers (name,created_at) VALUES (?,?)").bind(name, stamp).run();
    } else if (action === "saveItem") {
      const name = str(body.name);
      const supplierId = body.supplierId == null || body.supplierId === 0 ? null : int(body.supplierId, 1);
      if (supplierId && !await database.prepare("SELECT id FROM suppliers WHERE id=?").bind(supplierId).first()) throw new InputError("発注元を選んでください。");
      const kind = body.kind === "warehouse" || body.kind === "store" ? body.kind : null;
      if (!kind) throw new InputError("管理方法を選んでください。");
      const unitName = str(body.unitName, 12);
      const perCase = int(body.unitsPerCase, 1, 100000);
      const base = 0;
      const line = kind === "warehouse" ? int(body.reorderLineUnits, 1) : 0;
      const fixed = int(body.fixedOrderCases, 1, 10000);
      const days = int(body.leadDays, 0, 365);
      const stock = kind === "warehouse" ? int(body.warehouseUnits) : 0;
      if (body.id) {
        const id = int(body.id, 1);
        const old = await database.prepare("SELECT * FROM items WHERE id=? AND active=1").bind(id).first<ItemRow>();
        if (!old) throw new InputError("品目が見つかりません。");
        if (kind !== old.kind || unitName !== old.unit_name) {
          const orders = await database.prepare("SELECT id FROM order_lines WHERE item_id=? LIMIT 1").bind(id).first();
          if (old.warehouse_units !== 0 || orders) throw new InputError("在庫または発注記録がある品目の管理方法・単位は変更できません。別の品目として登録してください。");
        }
        await snapshotOrders(database);
        await database.prepare("UPDATE items SET name=?,supplier_id=?,kind=?,unit_name=?,units_per_case=?,store_base_units=?,reorder_line_units=?,fixed_order_cases=?,lead_days=?,updated_at=? WHERE id=? AND active=1")
          .bind(name, supplierId, kind, unitName, perCase, base, line, fixed, days, stamp, id).run();
      } else {
        await database.prepare("INSERT INTO items (name,supplier_id,kind,unit_name,units_per_case,store_base_units,reorder_line_units,fixed_order_cases,lead_days,warehouse_units,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)")
          .bind(name, supplierId, kind, unitName, perCase, base, line, fixed, days, stock, stamp, stamp).run();
      }
    } else if (action === "archiveItem") {
      const id = int(body.id, 1);
      const item = await database.prepare("SELECT warehouse_units FROM items WHERE id=? AND active=1").bind(id).first<{warehouse_units:number}>();
      if (!item) throw new InputError("品目が見つかりません。");
      if (item.warehouse_units !== 0 || await database.prepare("SELECT id FROM order_lines WHERE item_id=? AND status='sent'").bind(id).first()) throw new InputError("在庫または到着待ちがある品目は登録から外せません。先に在庫と発注を確認してください。");
      await database.prepare("UPDATE items SET active=0,updated_at=? WHERE id=?").bind(stamp, id).run();
      await database.prepare("DELETE FROM order_lines WHERE item_id=? AND status='draft'").bind(id).run();
    } else if (action === "setStock" || action === "withdraw") {
      const id = int(body.itemId, 1);
      const item = await database.prepare("SELECT * FROM items WHERE id=? AND active=1").bind(id).first<ItemRow>();
      if (!item || item.kind !== "warehouse") throw new InputError("倉庫管理品を選んでください。");
      const units = int(body.cases, 0, 10000) * item.units_per_case + int(body.loose, 0, item.units_per_case - 1);
      if (action === "withdraw") {
        if (units <= 0) throw new InputError("持ち出す数量を入力してください。");
        if (units > item.warehouse_units) throw new InputError("倉庫在庫より多い数は持ち出せません。");
        const result = await database.prepare("UPDATE items SET warehouse_units=warehouse_units-?,updated_at=? WHERE id=? AND warehouse_units>=?").bind(units, stamp, id, units).run();
        if (!result.meta.changes) throw new InputError("倉庫在庫より多い数は持ち出せません。");
      } else {
        await database.prepare("UPDATE items SET warehouse_units=?,updated_at=? WHERE id=?").bind(units, stamp, id).run();
      }
    } else if (action === "draftAdd") {
      const id = int(body.itemId, 1);
      const item = await database.prepare("SELECT * FROM items WHERE id=? AND active=1").bind(id).first<ItemRow>();
      if (!item) throw new InputError("品目が見つかりません。");
      if (item.kind === "warehouse" && await database.prepare("SELECT id FROM order_lines WHERE item_id=? AND status='sent'").bind(id).first()) {
        throw new InputError("この品目は到着待ちの発注があります。");
      }
      const cases = int(body.cases ?? item.fixed_order_cases, 1, 10000);
      const existing = await database.prepare("SELECT id FROM order_lines WHERE item_id=? AND status='draft'").bind(id).first<{ id: number }>();
      if (existing) {
        await database.prepare("UPDATE order_lines SET cases=?,units_per_case=?,updated_at=? WHERE id=?").bind(cases, item.units_per_case, stamp, existing.id).run();
      } else {
        await database.prepare("INSERT INTO order_lines (item_id,cases,units_per_case,received_units,cancelled_units,status,created_at,updated_at) VALUES (?,?,?,0,0,'draft',?,?)").bind(id, cases, item.units_per_case, stamp, stamp).run();
      }
    } else if (action === "draftAddMany") {
      const ids = Array.isArray(body.itemIds) ? [...new Set(body.itemIds.map((value) => int(value, 1)))] : [];
      if (!ids.length || ids.length > 100) throw new InputError("追加する発注候補を確認してください。");
      const statements = [];
      for (const id of ids) {
        const item = await database.prepare("SELECT i.* FROM items i WHERE i.id=? AND i.active=1 AND i.kind='warehouse' AND i.warehouse_units<i.reorder_line_units AND NOT EXISTS (SELECT 1 FROM order_lines l WHERE l.item_id=i.id AND l.status IN ('draft','sent'))").bind(id).first<ItemRow>();
        if (!item) throw new InputError("発注候補が更新されています。画面を読み込み直してください。");
        statements.push(database.prepare("INSERT INTO order_lines (item_id,cases,units_per_case,received_units,cancelled_units,status,created_at,updated_at) VALUES (?,?,?,0,0,'draft',?,?)").bind(id, item.fixed_order_cases, item.units_per_case, stamp, stamp));
      }
      await database.batch(statements);
    } else if (action === "draftUpdate") {
      if (!await database.prepare("SELECT id FROM order_lines WHERE id=? AND status='draft'").bind(int(body.id,1)).first()) throw new InputError("発注リストが更新されています。");
      await database.prepare("UPDATE order_lines SET cases=?,updated_at=? WHERE id=? AND status='draft'").bind(int(body.cases, 1, 10000), stamp, int(body.id, 1)).run();
    } else if (action === "draftRemove") {
      if (!await database.prepare("SELECT id FROM order_lines WHERE id=? AND status='draft'").bind(int(body.id,1)).first()) throw new InputError("発注リストが更新されています。");
      await database.prepare("DELETE FROM order_lines WHERE id=? AND status='draft'").bind(int(body.id, 1)).run();
    } else if (action === "commitSend") {
      const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map((x) => int(x, 1)))] : [];
      if (!ids.length || ids.length > 1000) throw new InputError("送信する品目は1〜1000件で指定してください。");
      const batchId = crypto.randomUUID();
      const statements = [];
      const sendingItems = new Set<number>();
      for (const id of ids) {
        const line = await database.prepare("SELECT l.*,i.lead_days,i.kind FROM order_lines l JOIN items i ON i.id=l.item_id WHERE l.id=? AND l.status='draft' AND i.active=1").bind(id).first<LineRow & { lead_days: number; kind: string }>();
        if (!line) throw new InputError("発注リストが更新されています。読み込み直してください。");
        if (sendingItems.has(line.item_id)) throw new InputError("同じ品目が発注リストで重複しています。不要な行を外してから送信してください。");
        sendingItems.add(line.item_id);
        if (line.kind === "warehouse" && await database.prepare("SELECT id FROM order_lines WHERE item_id=? AND status='sent'").bind(line.item_id).first()) throw new InputError("同じ倉庫品に到着待ちがあります。発注内容を確認してください。");
        const due = jstDate(new Date(Date.now() + line.lead_days * 86400000));
        statements.push(database.prepare("UPDATE order_lines SET batch_id=?,status='sent',sent_at=?,due_date=?,updated_at=?,item_name=(SELECT name FROM items WHERE id=order_lines.item_id),unit_name_at_order=(SELECT unit_name FROM items WHERE id=order_lines.item_id),supplier_id_at_order=(SELECT supplier_id FROM items WHERE id=order_lines.item_id),supplier_name=COALESCE((SELECT s.name FROM items i LEFT JOIN suppliers s ON s.id=i.supplier_id WHERE i.id=order_lines.item_id),'発注元未設定') WHERE id=? AND status='draft'").bind(batchId, stamp, due, stamp, id));
      }
      await database.batch(statements);
    } else if (action === "receive") {
      const id = int(body.id, 1);
      const line = await database.prepare("SELECT l.*,i.kind,i.warehouse_units,i.inventory_revision FROM order_lines l JOIN items i ON i.id=l.item_id WHERE l.id=? AND l.status='sent'").bind(id).first<LineRow & { kind: string; warehouse_units: number; inventory_revision: number }>();
      if (!line) throw new InputError("到着待ちの発注が見つかりません。");
      validateLine(line);
      const units = int(body.cases, 0, 10000) * line.units_per_case + int(body.loose, 0, line.units_per_case - 1);
      const remaining = line.cases * line.units_per_case - line.received_units - line.cancelled_units;
      if (units <= 0 || units > remaining) throw new InputError("届いた数量が残数を超えています。");
      const closed = units === remaining;
      const reversible = line.received_units === 0 || line.inventory_revision_at_receipt === line.inventory_revision;
      const statements = [database.prepare("UPDATE order_lines SET received_units=received_units+?,status=?,last_closed_action=?,last_closed_units=?,last_closed_stock_credited=?,completed_at=?,updated_at=?,inventory_revision_at_receipt=? WHERE id=? AND status='sent'").bind(units, closed ? "closed" : "sent", closed ? "receive" : null, closed ? units : 0, closed && line.kind === "warehouse" ? 1 : 0, closed ? stamp : null, stamp, line.kind === "warehouse" && reversible ? line.inventory_revision + 1 : null, id)];
      if (line.kind === "warehouse") statements.push(database.prepare("UPDATE items SET warehouse_units=warehouse_units+?,updated_at=? WHERE id=?").bind(units, stamp, line.item_id));
      statements.push(orderEvent(database, id, "receive", units, 0, line.kind === "warehouse" ? units : 0, stamp));
      await database.batch(statements);
    } else if (action === "cancelRemaining") {
      const id = int(body.id, 1);
      const line = await database.prepare("SELECT * FROM order_lines WHERE id=? AND status='sent'").bind(id).first<LineRow>();
      if (!line) throw new InputError("到着待ちの発注が見つかりません。");
      validateLine(line);
      const remaining = line.cases * line.units_per_case - line.received_units - line.cancelled_units;
      if (remaining <= 0) throw new InputError("キャンセルする残数がありません。");
      await database.batch([
        database.prepare("UPDATE order_lines SET cancelled_units=cancelled_units+?,status='closed',last_closed_action='cancel',last_closed_units=?,last_closed_stock_credited=0,completed_at=?,updated_at=? WHERE id=? AND status='sent'").bind(remaining, remaining, stamp, stamp, id),
        orderEvent(database, id, "cancel_remaining", 0, remaining, 0, stamp),
      ]);
    } else if (action === "bulkHideCompleted") {
      const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map((value) => int(value, 1)))] : [];
      if (!ids.length || ids.length > 1000) throw new InputError("削除する完了履歴を確認してください。");
      if (!await database.prepare("SELECT id FROM order_lines WHERE id IN (SELECT value FROM json_each(?)) AND status='closed' AND hidden_at IS NULL LIMIT 1").bind(JSON.stringify(ids)).first()) throw new InputError("対象の完了履歴が見つかりません。");
      const statements = [];
      for (let index = 0; index < ids.length; index += 99) {
        const chunk = ids.slice(index, index + 99);
        statements.push(database.prepare(`UPDATE order_lines SET hidden_at=? WHERE id IN (${chunk.map(() => "?").join(",")}) AND status='closed' AND hidden_at IS NULL`).bind(stamp, ...chunk));
      }
      const results = await database.batch(statements);
      if (!results.some((result) => result.meta.changes)) throw new InputError("対象の完了履歴が見つかりません。画面を読み込み直してください。");
    } else if (action === "hideCompleted" || action === "showCompleted") {
      const id = int(body.id, 1);
      const target = await database.prepare("SELECT hidden_at FROM order_lines WHERE id=? AND status='closed'").bind(id).first<{hidden_at:string|null}>();
      if (!target || (action === "hideCompleted" ? !!target.hidden_at : !target.hidden_at)) throw new InputError("対象の完了履歴が見つかりません。");
      const query = action === "hideCompleted"
        ? "UPDATE order_lines SET hidden_at=? WHERE id=? AND status='closed' AND hidden_at IS NULL"
        : "UPDATE order_lines SET hidden_at=NULL WHERE id=? AND status='closed' AND hidden_at IS NOT NULL";
      const result = action === "hideCompleted"
        ? await database.prepare(query).bind(stamp, id).run()
        : await database.prepare(query).bind(id).run();
      if (!result.meta.changes) throw new InputError("対象の完了履歴が見つかりません。画面を読み込み直してください。");
    } else if (action === "restoreCompletion" || action === "undoReceipts") {
      const id = int(body.id, 1);
      const status = action === "restoreCompletion" ? "closed" : "sent";
      const line = await database.prepare("SELECT l.*,i.kind,i.warehouse_units,i.inventory_revision FROM order_lines l JOIN items i ON i.id=l.item_id WHERE l.id=? AND l.status=? AND l.hidden_at IS NULL").bind(id, status).first<LineRow & { kind: string; warehouse_units: number; inventory_revision: number }>();
      if (!line || (action === "undoReceipts" && line.received_units <= 0)) throw new InputError("取り消せる受取記録が見つかりません。");
      validateLine(line);
      const orderedUnits = line.cases * line.units_per_case;
      if (line.received_units < 0 || line.cancelled_units < 0 || line.received_units + line.cancelled_units > orderedUnits || (status === "closed" && line.received_units + line.cancelled_units !== orderedUnits)) {
        throw new InputError("発注の数量を確認してください。");
      }
      if (line.kind === "warehouse" && line.received_units > 0 && (line.inventory_revision_at_receipt === null || line.inventory_revision_at_receipt !== line.inventory_revision)) throw new InputError("受取後の在庫に変更があるか、以前の記録のため安全に取り消せません。倉庫の実数を確認して訂正してください。");
      if (line.kind === "warehouse" && line.warehouse_units < line.received_units) throw new InputError("受取後に持ち出したため、取消に必要な在庫がありません。持ち出しと実在庫を確認してから訂正してください。");
      const statements = [];
      if (line.kind === "warehouse" && line.received_units > 0) {
        statements.push(database.prepare("UPDATE items SET warehouse_units=warehouse_units-?,updated_at=? WHERE id=?").bind(line.received_units, stamp, line.item_id));
      }
      statements.push(database.prepare("UPDATE order_lines SET received_units=0,cancelled_units=0,status='sent',last_closed_action=NULL,last_closed_units=0,last_closed_stock_credited=0,completed_at=NULL,inventory_revision_at_receipt=NULL,updated_at=? WHERE id=? AND status=?").bind(stamp, id, status));
      statements.push(orderEvent(database, id, action === "restoreCompletion" ? "restore_completion" : "undo_receipts", -line.received_units, -line.cancelled_units, line.kind === "warehouse" ? -line.received_units : 0, stamp));
      await database.batch(statements);
    } else if (action === "saveRecipient") {
      const email = str(body.email, 200);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new InputError("メールアドレスを確認してください。");
      await database.prepare("INSERT INTO settings (key,value) VALUES ('recipient_email',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(email).run();
    } else throw new InputError("操作を確認してください。");
    await operation.commit();
    return NextResponse.json({ ok: true });
  } catch (error) { return responseError(error); }
}
