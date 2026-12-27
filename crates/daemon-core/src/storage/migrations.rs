use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use include_dir::{Dir, include_dir};
use rusqlite::{Connection, backup};
use rusqlite_migration::{Migrations, SchemaVersion};
use uuid::Uuid;

use crate::storage::errors::StorageError;

pub const LATEST_SCHEMA_VERSION: usize = 2;

static MIGRATIONS_DIR: Dir<'static> = include_dir!("$CARGO_MANIFEST_DIR/migrations");

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigrationReport {
    pub applied: bool,
    pub previous_version: usize,
    pub current_version: usize,
    pub backup_path: Option<PathBuf>,
}

pub fn migrations() -> Result<Migrations<'static>, StorageError> {
    Migrations::from_directory(&MIGRATIONS_DIR)
        .map_err(|err| StorageError::Migration(err.to_string()))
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

    let migs = migrations()?;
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

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn directory_migrations_load_and_validate_against_sqlite() {
        let migs = migrations().expect("load embedded migrations directory");
        migs.validate()
            .expect("all directory migrations must pass rusqlite_migration::validate()");
    }
}
