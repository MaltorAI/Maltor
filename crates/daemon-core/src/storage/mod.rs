//! SQLite `bundled` WAL persistence, automatic pre-migration backup, and dedicated blocking worker.

mod client;
mod errors;
mod migrations;
mod records;

pub use client::{PragmaSnapshot, StorageClient, StorageOpenOptions, StorageTarget};
pub use errors::{StorageError, map_rusqlite_error};
pub use migrations::{LATEST_SCHEMA_VERSION, MigrationReport, migrations};
pub use records::{
    AppendThreadEventInput, AssistantTurnPatch, CreateTurnPairInput, IdempotentTurnPair,
    OrphanRecoveryReport, ProjectPatch, ResolveApprovalInput, SystemMetaRecord, ThreadEventPayload,
};
