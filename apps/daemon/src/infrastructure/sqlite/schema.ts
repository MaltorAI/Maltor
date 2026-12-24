import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const systemMeta = sqliteTable("system_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export type SystemMetaRow = typeof systemMeta.$inferSelect;

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    directoriesJson: text("directories_json").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("projects_updated_at_idx").on(table.updatedAt)]
);

export type ProjectRow = typeof projects.$inferSelect;

export const threads = sqliteTable(
  "threads",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    agentDriver: text("agent_driver").notNull(),
    model: text("model"),
    status: text("status").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("threads_project_id_idx").on(table.projectId),
    index("threads_updated_at_idx").on(table.updatedAt),
  ]
);

export type ThreadRow = typeof threads.$inferSelect;

export const turns = sqliteTable(
  "turns",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    status: text("status").notNull(),
    runId: text("run_id"),
    idempotencyKey: text("idempotency_key"),
    createdAt: text("created_at").notNull(),
    completedAt: text("completed_at"),
  },
  (table) => [
    index("turns_thread_created_idx").on(table.threadId, table.createdAt),
    index("turns_run_id_idx").on(table.runId),
    uniqueIndex("turns_thread_idempotency_uidx").on(
      table.threadId,
      table.idempotencyKey
    ),
  ]
);

export type TurnRow = typeof turns.$inferSelect;

export const events = sqliteTable(
  "events",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    id: text("id").notNull().unique(),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    turnId: text("turn_id")
      .notNull()
      .references(() => turns.id, { onDelete: "cascade" }),
    runId: text("run_id"),
    type: text("type").notNull(),
    payloadJson: text("payload_json").notNull(),
    occurredAt: text("occurred_at").notNull(),
  },
  (table) => [
    index("events_thread_seq_idx").on(table.threadId, table.seq),
    index("events_turn_seq_idx").on(table.turnId, table.seq),
  ]
);

export type EventRow = typeof events.$inferSelect;

export const approvals = sqliteTable(
  "approvals",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    turnId: text("turn_id")
      .notNull()
      .references(() => turns.id, { onDelete: "cascade" }),
    toolName: text("tool_name").notNull(),
    summary: text("summary").notNull(),
    risk: text("risk").notNull(),
    payloadJson: text("payload_json").notNull(),
    status: text("status").notNull(),
    decisionReason: text("decision_reason"),
    createdAt: text("created_at").notNull(),
    resolvedAt: text("resolved_at"),
  },
  (table) => [
    index("approvals_status_created_idx").on(table.status, table.createdAt),
    index("approvals_thread_status_idx").on(table.threadId, table.status),
  ]
);

export type ApprovalRow = typeof approvals.$inferSelect;
