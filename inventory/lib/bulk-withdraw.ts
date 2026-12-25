import { InputError } from "./mutations";
type Row = { id: number; name: string; kind: string; active: number; units_per_case: number; warehouse_units: number };
export async function bulkWithdraw(database: D1Database, body: Record<string, unknown>, stamp: string) {
  const requestId = body.requestId;
  if (typeof requestId !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(requestId)) throw new InputError("操作をやり直してください。");
  if (!Array.isArray(body.entries) || !body.entries.length || body.entries.length > 100) throw new InputError("持ち出す品目を1〜100件で指定してください。");
  const ids = new Set<number>();
  const entries = body.entries.map((raw: unknown) => {
    if (!raw || typeof raw !== "object") throw new InputError("品目を確認してください。");
    const r = raw as Record<string, unknown>;
    const { itemId, cases, loose, perCase } = r;
    if (typeof itemId !== "number" || !Number.isInteger(itemId) || itemId <= 0 || ids.has(itemId)) throw new InputError("品目の重複や選択内容を確認してください。");
    ids.add(itemId);
    if (typeof cases !== "number" || !Number.isInteger(cases) || cases < 0 || cases > 10000 || typeof loose !== "number" || !Number.isInteger(loose) || loose < 0 || typeof perCase !== "number" || !Number.isInteger(perCase) || perCase < 1 || loose >= perCase) throw new InputError("数量を確認してください。");
    const units = cases * perCase + loose;
    if (units <= 0 || units > 1000000) throw new InputError("持ち出す数量を確認してください。");
    return { itemId, units, perCase };
  });
  const payload = JSON.stringify(entries);
  const prior = await database.prepare("SELECT payload FROM withdrawal_batches WHERE id=?").bind(requestId).first<{payload:string}>();
  if (prior) { if (prior.payload !== payload) throw new InputError("操作内容が変わっています。画面を開き直してください。"); return; }
  for (const e of entries) {
    const item = await database.prepare("SELECT id,name,kind,active,units_per_case,warehouse_units FROM items WHERE id=?").bind(e.itemId).first<Row>();
    if (!item || item.kind !== "warehouse" || !item.active) throw new InputError("倉庫管理品を選んでください。");
    if (item.units_per_case !== e.perCase) throw new InputError(`${item.name}のケース入数が変わっています。画面を読み込み直してください。`);
    if (item.warehouse_units < e.units) throw new InputError(`${item.name}の在庫が不足しています。全件の持ち出しを中止しました。`);
  }
  try {
    await database.batch([
      database.prepare("INSERT INTO withdrawal_batches (id,payload,valid,created_at) SELECT ?,?,NOT EXISTS (SELECT 1 FROM json_each(?) j LEFT JOIN items i ON i.id=json_extract(j.value,'$.itemId') WHERE i.id IS NULL OR i.active<>1 OR i.kind<>'warehouse' OR i.units_per_case<>json_extract(j.value,'$.perCase') OR i.warehouse_units<json_extract(j.value,'$.units')),?").bind(requestId,payload,payload,stamp),
      database.prepare("INSERT INTO stock_movements (batch_id,item_id,item_name,units,units_per_case,unit_name,created_at) SELECT ?,i.id,i.name,json_extract(j.value,'$.units'),i.units_per_case,i.unit_name,? FROM json_each(?) j JOIN items i ON i.id=json_extract(j.value,'$.itemId')").bind(requestId,stamp,payload),
      database.prepare("UPDATE items SET warehouse_units=warehouse_units-(SELECT json_extract(j.value,'$.units') FROM json_each(?) j WHERE json_extract(j.value,'$.itemId')=items.id),updated_at=? WHERE id IN (SELECT json_extract(value,'$.itemId') FROM json_each(?))").bind(payload,stamp,payload),
    ]);
  } catch (error) {
    const done = await database.prepare("SELECT payload FROM withdrawal_batches WHERE id=?").bind(requestId).first<{payload:string}>();
    if (done?.payload === payload) return;
    console.error(error);
    throw new InputError("在庫または品目の設定が更新されています。全件の持ち出しを中止しました。画面を読み込み直してください。");
  }
}
