import { env } from "cloudflare:workers";

const RETENTION_DAYS = 14;
const EXPIRED_LINES = "SELECT id FROM order_lines WHERE status='closed' AND completed_at < ?";

export async function cleanupCompletedHistory() {
  if (!env.DB) throw new Error("在庫データに接続できません。");
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE order_lines SET completed_at=COALESCE((SELECT MAX(e.created_at) FROM order_events e WHERE e.order_line_id=order_lines.id AND e.event_type IN ('receive','cancel_remaining')), updated_at) WHERE status='closed' AND completed_at IS NULL"),
    env.DB.prepare(`DELETE FROM order_events WHERE order_line_id IN (${EXPIRED_LINES})`).bind(cutoff),
    env.DB.prepare("DELETE FROM order_lines WHERE status='closed' AND completed_at < ?").bind(cutoff),
    env.DB.prepare("INSERT INTO settings(key,value) VALUES('data_revision','1') ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1"),
  ]);
  return results[2].meta.changes ?? 0;
}
