import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    if (!env.DB) throw new Error("在庫データに接続できません。");
    const result = await env.DB.prepare("SELECT 'event-'||id AS id,request_id AS batch_id,item_name,ABS(delta) AS units,units_per_case,unit_name,created_at,action,delta,stock_before,stock_after FROM inventory_events UNION ALL SELECT 'legacy-'||m.id,m.batch_id,m.item_name,m.units,m.units_per_case,m.unit_name,m.created_at,'withdrawMany',-m.units,NULL,NULL FROM stock_movements m WHERE NOT EXISTS (SELECT 1 FROM mutation_requests r WHERE r.id=m.batch_id) ORDER BY created_at DESC,id DESC LIMIT 100").all();
    return NextResponse.json({ movements: result.results });
  } catch (error) { console.error(error); return NextResponse.json({ error: "持ち出し履歴を読み込めませんでした。" }, { status: 503 }); }
}
