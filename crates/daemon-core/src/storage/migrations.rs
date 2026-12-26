use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, backup};
use rusqlite_migration::{M, Migrations, SchemaVersion};
use uuid::Uuid;

use crate::storage::errors::StorageError;

pub const LATEST_SCHEMA_VERSION: usize = 2;

const MIGRATION_001_SYSTEM_META: &str = r#"
CREATE TABLE IF NOT EXISTS `system_meta` (
    `key` text PRIMARY KEY,
    `value` text NOT NULL,
    `updated_at` text NOT NULL
);
"#;

const MIGRATION_002_CORE_AGENT_LOOP: &str = r#"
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
"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigrationReport {
    pub applied: bool,
    pub previous_version: usize,
    pub current_version: usize,
    pub backup_path: Option<PathBuf>,
}

pub fn migrations() -> Migrations<'static> {
    Migrations::new(vec![
        M::up(MIGRATION_001_SYSTEM_META),
        M::up(MIGRATION_002_CORE_AGENT_LOOP),
    ])
}

pub(crate) fn ensure_dir_0700(dir: &Path) -> Result<(), StorageError> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
        if !dir.exists() {
            let mut builder = fs::DirBuilder::new();
            builder.recursive(true).mode(0o700);
            builder.create(dir)?;
        }
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    }
    #[cfg(not(unix))]
    {
        if !dir.exists() {
            fs::create_dir_all(dir)?;
        }
    }
    Ok(())
}

pub(crate) fn run_migrations_with_backup(
    conn: &mut Connection,
    db_path: Option<&Path>,
    backups_dir: Option<&Path>,
    target_version: Option<usize>,
) -> Result<MigrationReport, StorageError> {
    let target = target_version.unwrap_or(LATEST_SCHEMA_VERSION);
    if target == 0 || target > LATEST_SCHEMA_VERSION {
        return Err(StorageError::Migration(format!(
            "target schema version {target} is outside 1..={LATEST_SCHEMA_VERSION}"
        )));
    }

    let migs = migrations();
    let current_schema = migs
        .current_version(conn)
        .map_err(|err| StorageError::Migration(err.to_string()))?;

    let previous_version = match current_schema {
        SchemaVersion::NoneSet => 0,
        SchemaVersion::Inside(v) => v.get(),
        SchemaVersion::Outside(v) => {
            return Err(StorageError::Migration(format!(
                "database user_version {} is newer than supported version {}",
                v.get(),
                LATEST_SCHEMA_VERSION
            )));
        }
    };

    if previous_version >= target {
        return Ok(MigrationReport {
            applied: false,
            previous_version,
            current_version: previous_version,
            backup_path: None,
        });
    }

    let existing_table_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
        [],
        |row| row.get(0),
    )?;

    let mut backup_path = None;
    if existing_table_count > 0
        && let Some(file_path) = db_path
    {
        let target_backups_dir = match backups_dir {
            Some(dir) => dir.to_path_buf(),
            None => file_path
                .parent()
                .unwrap_or_else(|| Path::new("."))
                .join("backups"),
        };
        ensure_dir_0700(&target_backups_dir)?;

        let filename = format!(
            "maltor-pre-migrate-v{previous_version}-to-v{target}-{}.sqlite",
            Uuid::new_v4().simple()
        );
        let dest = target_backups_dir.join(filename);
        backup_connection(conn, &dest)?;
        backup_path = Some(dest);
    }

    migs.to_version(conn, target)
        .map_err(|err| StorageError::Migration(err.to_string()))?;
    conn.execute_batch("PRAGMA foreign_keys = ON;")?;

    Ok(MigrationReport {
        applied: true,
        previous_version,
        current_version: target,
        backup_path,
    })
}

pub(crate) fn backup_connection(src: &Connection, dest_path: &Path) -> Result<(), StorageError> {
    if let Some(parent) = dest_path.parent() {
        ensure_dir_0700(parent)?;
    }

    let mut dst = Connection::open(dest_path)?;
    {
        let backup_handle = backup::Backup::new(src, &mut dst)?;
        backup_handle.run_to_completion(100, Duration::from_millis(10), None)?;
    }
    drop(dst);

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dest_path, fs::Permissions::from_mode(0o600))?;
    }

    Ok(())
}
