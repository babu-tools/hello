// Every write is committed with its revision check and retry receipt in one D1
// transaction. Reads used to calculate writes cannot silently become stale.
export class ConflictError extends Error {}
export class InputError extends Error {}
export async function mutation(database: D1Database, body: Record<string, unknown>) {
  if (typeof body.requestId !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(body.requestId)) throw new InputError("画面を再読み込みして、もう一度操作してください。");
  if (!Number.isSafeInteger(body.expectedRevision) || Number(body.expectedRevision) < 0) throw new InputError("画面を再読み込みして、もう一度操作してください。");
  const payload = JSON.stringify(body);
  const previous = await database.prepare("SELECT payload FROM mutation_requests WHERE id=?").bind(body.requestId).first<{payload:string}>();
  if (previous) {
    if (previous.payload !== payload) throw new InputError("操作内容が変わっています。画面を再読み込みしてください。");
    return { duplicate: true, database, commit: async () => {} };
  }
  const revision = await database.prepare("SELECT value FROM settings WHERE key='data_revision'").first<{value:string}>();
  if (Number(revision?.value ?? 0) !== body.expectedRevision) throw new ConflictError("ほかの操作でデータが更新されました。入力画面を閉じ、最新の内容を確認してからもう一度操作してください。");
  const before = await database.prepare("SELECT id,warehouse_units FROM items").all<{id:number;warehouse_units:number}>();
  const beforeJson = JSON.stringify(before.results);
  const statements: D1PreparedStatement[] = [];
  // The handlers use this facade to collect writes, while validation reads go
  // directly to D1. A revision guard at commit protects every validation read.
  const facade = {
    prepare(sql: string) {
      let statement = database.prepare(sql);
      const prepared = {
        bind(...values: unknown[]) { statement = statement.bind(...values); return prepared; },
        first<T>(column?: string) { return column === undefined ? statement.first<T>() : statement.first<T>(column); },
        all<T>() { return statement.all<T>(); },
        async run() { statements.push(statement); return { meta: { changes: 1 } }; },
        get statement() { return statement; },
      };
      return prepared;
    },
    async batch(batch: {statement: D1PreparedStatement}[]) {
      statements.push(...batch.map(s => s.statement));
      return batch.map(() => ({meta:{changes:1}}));
    },
  } as unknown as D1Database;
  return {
    duplicate: false, database: facade,
    async commit() {
      try {
        await database.batch([
          database.prepare("INSERT INTO mutation_requests(id,payload,valid,created_at) VALUES(?,?,COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key='data_revision'),0)=?,?)").bind(body.requestId,payload,body.expectedRevision,new Date().toISOString()),
          ...statements,
          database.prepare("INSERT INTO inventory_events(request_id,item_id,item_name,units_per_case,unit_name,action,delta,stock_before,stock_after,created_at) SELECT ?,i.id,i.name,i.units_per_case,i.unit_name,?,i.warehouse_units-COALESCE(json_extract(j.value,'$.warehouse_units'),0),COALESCE(json_extract(j.value,'$.warehouse_units'),0),i.warehouse_units,? FROM items i LEFT JOIN json_each(?) j ON json_extract(j.value,'$.id')=i.id WHERE i.warehouse_units<>COALESCE(json_extract(j.value,'$.warehouse_units'),0)").bind(body.requestId,String(body.action),new Date().toISOString(),beforeJson),
          database.prepare("UPDATE items SET inventory_revision=inventory_revision+1 WHERE warehouse_units<>COALESCE((SELECT json_extract(j.value,'$.warehouse_units') FROM json_each(?) j WHERE json_extract(j.value,'$.id')=items.id),0)").bind(beforeJson),
          database.prepare("INSERT INTO settings(key,value) VALUES('data_revision',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(String(Number(body.expectedRevision)+1)),
        ]);
      } catch (error) {
        const saved = await database.prepare("SELECT payload FROM mutation_requests WHERE id=?").bind(body.requestId).first<{payload:string}>();
        if (saved?.payload === payload) return;
        const latest = await database.prepare("SELECT value FROM settings WHERE key='data_revision'").first<{value:string}>();
        if (Number(latest?.value ?? 0) !== body.expectedRevision) throw new ConflictError("ほかの操作でデータが更新されました。入力画面を閉じ、最新の内容を確認してからもう一度操作してください。");
        throw error;
      }
    },
  };
}
