import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// This private deployment identifies each device by a digest of its subscription.
// The endpoint and browser keys are only used in memory during the request.
export const preferences = sqliteTable("devices", {
  device: text("device").primaryKey(),
  station: text("station").notNull(),
  grade: text("grade").notNull(),
  watch: integer("watch").notNull(),
  revision: text("revision").notNull(),
  testAt: integer("test_at"),
});

export const delivered = sqliteTable("claims", {
  key: text("key").primaryKey(),
  expires: integer("expires").notNull(),
});
