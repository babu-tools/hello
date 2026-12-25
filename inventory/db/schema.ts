import { integer, sqliteTable, text, check, index } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const suppliers = sqliteTable("suppliers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  createdAt: text("created_at").notNull(),
});

export const items = sqliteTable("items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  supplierId: integer("supplier_id").references(() => suppliers.id),
  kind: text("kind", { enum: ["warehouse", "store"] }).notNull(),
  unitName: text("unit_name").notNull().default("個"),
  unitsPerCase: integer("units_per_case").notNull().default(1),
  storeBaseUnits: integer("store_base_units").notNull().default(0),
  reorderLineUnits: integer("reorder_line_units").notNull().default(0),
  fixedOrderCases: integer("fixed_order_cases").notNull().default(1),
  leadDays: integer("lead_days").notNull().default(1),
  warehouseUnits: integer("warehouse_units").notNull().default(0),
  inventoryRevision: integer("inventory_revision").notNull().default(0),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const orderLines = sqliteTable("order_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemId: integer("item_id").notNull().references(() => items.id),
  batchId: text("batch_id"),
  itemName: text("item_name"),
  supplierName: text("supplier_name"),
  supplierIdAtOrder: integer("supplier_id_at_order"),
  unitNameAtOrder: text("unit_name_at_order"),
  inventoryRevisionAtReceipt: integer("inventory_revision_at_receipt"),
  cases: integer("cases").notNull(),
  unitsPerCase: integer("units_per_case").notNull(),
  receivedUnits: integer("received_units").notNull().default(0),
  cancelledUnits: integer("cancelled_units").notNull().default(0),
  status: text("status", { enum: ["draft", "sent", "closed"] }).notNull().default("draft"),
  lastClosedAction: text("last_closed_action", { enum: ["receive", "cancel"] }),
  lastClosedUnits: integer("last_closed_units").notNull().default(0),
  lastClosedStockCredited: integer("last_closed_stock_credited", { mode: "boolean" }).notNull().default(false),
  sentAt: text("sent_at"),
  dueDate: text("due_date"),
  hiddenAt: text("hidden_at"),
  completedAt: text("completed_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const orderEvents = sqliteTable("order_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderLineId: integer("order_line_id").notNull().references(() => orderLines.id),
  eventType: text("event_type", { enum: ["receive", "cancel_remaining", "undo_receipts", "restore_completion"] }).notNull(),
  receivedDelta: integer("received_delta").notNull().default(0),
  cancelledDelta: integer("cancelled_delta").notNull().default(0),
  warehouseDelta: integer("warehouse_delta").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const withdrawalBatches = sqliteTable("withdrawal_batches", {
  id: text("id").primaryKey(),
  payload: text("payload").notNull(),
  valid: integer("valid").notNull(),
  createdAt: text("created_at").notNull(),
}, table => [check("withdrawal_batch_valid", sql`${table.valid} = 1`)]);

export const stockMovements = sqliteTable("stock_movements", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  batchId: text("batch_id").notNull().references(() => withdrawalBatches.id),
  itemId: integer("item_id").notNull().references(() => items.id),
  itemName: text("item_name").notNull(),
  units: integer("units").notNull(),
  unitsPerCase: integer("units_per_case").notNull(),
  unitName: text("unit_name").notNull(),
  createdAt: text("created_at").notNull(),
});

export const mutationRequests = sqliteTable("mutation_requests", {
  id: text("id").primaryKey(),
  payload: text("payload").notNull(),
  valid: integer("valid").notNull(),
  createdAt: text("created_at").notNull(),
}, table => [check("mutation_revision_valid", sql`${table.valid} = 1`)]);

export const inventoryEvents = sqliteTable("inventory_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  requestId: text("request_id").notNull(),
  itemId: integer("item_id").notNull().references(() => items.id),
  itemName: text("item_name").notNull(),
  unitsPerCase: integer("units_per_case").notNull(),
  unitName: text("unit_name").notNull(),
  action: text("action").notNull(),
  delta: integer("delta").notNull(),
  stockBefore: integer("stock_before").notNull(),
  stockAfter: integer("stock_after").notNull(),
  createdAt: text("created_at").notNull(),
}, table => [index("idx_inventory_events_item").on(table.itemId, table.id)]);
