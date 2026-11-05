import { pgTable, text, jsonb, timestamp } from "drizzle-orm/pg-core";

// A club's operational snapshot is committed atomically. Row-level locking
// prevents an import and a walk-by status tap from overwriting each other.
export const operationsTable = pgTable("club_operations", {
  id: text("id").primaryKey(),
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const deviceSessionsTable = pgTable("device_sessions", {
  id: text("id").primaryKey(),
  data: jsonb("data").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
