CREATE TABLE IF NOT EXISTS `projects` (
    `id` text PRIMARY KEY,
    `name` text NOT NULL,
    `directories_json` text NOT NULL,
    `created_at` text NOT NULL,
    `updated_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `threads` (
    `id` text PRIMARY KEY,
    `project_id` text,
    `title` text NOT NULL,
    `agent_driver` text NOT NULL,
    `model` text,
    `status` text NOT NULL,
    `created_at` text NOT NULL,
    `updated_at` text NOT NULL,
    CONSTRAINT `fk_threads_project_id_projects_id_fk`
        FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS `turns` (
    `id` text PRIMARY KEY,
    `thread_id` text NOT NULL,
    `role` text NOT NULL,
    `content` text NOT NULL,
    `status` text NOT NULL,
    `run_id` text,
    `idempotency_key` text,
    `created_at` text NOT NULL,
    `completed_at` text,
    CONSTRAINT `fk_turns_thread_id_threads_id_fk`
        FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS `events` (
    `seq` integer PRIMARY KEY AUTOINCREMENT,
    `id` text NOT NULL UNIQUE,
    `thread_id` text NOT NULL,
    `turn_id` text NOT NULL,
    `run_id` text,
    `type` text NOT NULL,
    `payload_json` text NOT NULL,
    `occurred_at` text NOT NULL,
    CONSTRAINT `fk_events_thread_id_threads_id_fk`
        FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_events_turn_id_turns_id_fk`
        FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS `approvals` (
    `id` text PRIMARY KEY,
    `thread_id` text NOT NULL,
    `turn_id` text NOT NULL,
    `tool_name` text NOT NULL,
    `summary` text NOT NULL,
    `risk` text NOT NULL,
    `payload_json` text NOT NULL,
    `status` text NOT NULL,
    `decision_reason` text,
    `created_at` text NOT NULL,
    `resolved_at` text,
    CONSTRAINT `fk_approvals_thread_id_threads_id_fk`
        FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_approvals_turn_id_turns_id_fk`
        FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS `approvals_status_created_idx` ON `approvals` (`status`, `created_at`);
CREATE INDEX IF NOT EXISTS `approvals_thread_status_idx` ON `approvals` (`thread_id`, `status`);
CREATE INDEX IF NOT EXISTS `events_thread_seq_idx` ON `events` (`thread_id`, `seq`);
CREATE INDEX IF NOT EXISTS `events_turn_seq_idx` ON `events` (`turn_id`, `seq`);
CREATE INDEX IF NOT EXISTS `projects_updated_at_idx` ON `projects` (`updated_at`);
CREATE INDEX IF NOT EXISTS `threads_project_id_idx` ON `threads` (`project_id`);
CREATE INDEX IF NOT EXISTS `threads_updated_at_idx` ON `threads` (`updated_at`);
CREATE INDEX IF NOT EXISTS `turns_thread_created_idx` ON `turns` (`thread_id`, `created_at`);
CREATE INDEX IF NOT EXISTS `turns_run_id_idx` ON `turns` (`run_id`);
CREATE UNIQUE INDEX IF NOT EXISTS `turns_thread_idempotency_uidx` ON `turns` (`thread_id`, `idempotency_key`);
