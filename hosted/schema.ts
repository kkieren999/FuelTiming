import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Legacy registrations have no ciphertext. Background delivery is opt-in;
// only an authenticated, encrypted subscription/optional timing snapshot persists.
export const preferences = sqliteTable("devices", {
  device: text("device").primaryKey(),
  station: text("station").notNull(),
  grade: text("grade").notNull(),
  watch: integer("watch").notNull(),
  revision: text("revision").notNull(),
  testAt: integer("test_at"),
  sealed: text("sealed"),
  monitorUntil: integer("monitor_until"),
  demoStart: integer("demo_start"),
  horizon: integer("horizon"),
  planId: text("plan_id"),
  lastState: text("last_state"),
  lastChecked: integer("last_checked"),
  lastAlert: integer("last_alert"),
  lastAlertKind: text("last_alert_kind"),
});
export const delivered = sqliteTable("claims", {
  key: text("key").primaryKey(),
  expires: integer("expires").notNull(),
});
export const backgroundStatus = sqliteTable("background_status", {
  id: integer("id").primaryKey(),
  checkedAt: integer("checked_at").notNull(),
  checked: integer("checked").notNull(),
  accepted: integer("accepted").notNull(),
  failed: integer("failed").notNull(),
});
