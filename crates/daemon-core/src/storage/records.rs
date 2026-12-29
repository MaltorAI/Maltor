use std::str::FromStr;

pub use maltor_contract::events::thread::ThreadEventPayload;
use maltor_contract::events::thread::{
    ApprovalDecision, ApprovalRequest, ThreadEvent, ThreadEventType, ThreadStatus, TurnStatus,
};
use maltor_contract::ids::{
    ApprovalId, EventId, IdempotencyKey, ProjectId, RunId, ThreadId, TurnId,
};
use maltor_contract::rpc::projects::Project;
use maltor_contract::rpc::threads::{Thread, Turn};
use maltor_contract::validation::validate_safe_u64;
use rusqlite::{Connection, OptionalExtension, Row, TransactionBehavior, params};
use serde::{Deserialize, Serialize};

use crate::storage::errors::StorageError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemMetaRecord {
    pub key: String,
    pub value: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectPatch {
    pub name: Option<String>,
    pub directories: Option<Vec<String>>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreateTurnPairInput {
    pub user_turn: Turn,
    pub assistant_turn: Turn,
    pub run_id: RunId,
    pub idempotency_key: IdempotencyKey,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IdempotentTurnPair {
    pub user_turn: Turn,
    pub assistant_turn: Turn,
    pub run_id: RunId,
    pub idempotency_key: IdempotencyKey,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssistantTurnPatch {
    pub content: Option<String>,
    pub status: Option<TurnStatus>,
    pub completed_at: Option<Option<String>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct AppendThreadEventInput {
    pub id: EventId,
    pub thread_id: ThreadId,
    pub turn_id: TurnId,
    pub run_id: Option<RunId>,
    pub occurred_at: String,
    pub payload: ThreadEventPayload,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolveApprovalInput {
    pub id: ApprovalId,
    pub decision: ApprovalDecision,
    pub resolved_at: String,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OrphanRecoveryReport {
    pub interrupted_threads: u64,
    pub interrupted_turns: u64,
    pub denied_approvals: u64,
}

fn parse_db_enum<T: FromStr>(label: &'static str, raw: &str) -> Result<T, StorageError> {
    raw.parse::<T>()
        .map_err(|_| StorageError::internal(format!("unexpected {label} in database: {raw}")))
}

// --- Row decoders ---

fn decode_project(row: &Row<'_>) -> Result<Project, StorageError> {
    let id_raw: String = row.get(0)?;
    let name: String = row.get(1)?;
    let dirs_json: String = row.get(2)?;
    let created_at: String = row.get(3)?;
    let updated_at: String = row.get(4)?;

    let directories: Vec<String> = serde_json::from_str(&dirs_json).map_err(|err| {
        StorageError::internal(format!("invalid project directories JSON: {err}"))
    })?;

    Ok(Project {
        id: ProjectId::new(id_raw)?,
        name,
        directories,
        created_at,
        updated_at,
    })
}

fn decode_thread(row: &Row<'_>) -> Result<Thread, StorageError> {
    let id_raw: String = row.get(0)?;
    let project_id_raw: Option<String> = row.get(1)?;
    let title: String = row.get(2)?;
    let agent_driver: String = row.get(3)?;
    let model: Option<String> = row.get(4)?;
    let status_raw: String = row.get(5)?;
    let created_at: String = row.get(6)?;
    let updated_at: String = row.get(7)?;

    let project_id = project_id_raw.map(ProjectId::new).transpose()?;
    Ok(Thread {
        id: ThreadId::new(id_raw)?,
        project_id,
        title,
        agent_driver,
        model,
        status: parse_db_enum("thread status", &status_raw)?,
        created_at,
        updated_at,
    })
}

fn decode_turn(row: &Row<'_>) -> Result<Turn, StorageError> {
    let id_raw: String = row.get(0)?;
    let thread_id_raw: String = row.get(1)?;
    let role_raw: String = row.get(2)?;
    let content: String = row.get(3)?;
    let status_raw: String = row.get(4)?;
    let created_at: String = row.get(5)?;
    let completed_at: Option<String> = row.get(6)?;

    Ok(Turn {
        id: TurnId::new(id_raw)?,
        thread_id: ThreadId::new(thread_id_raw)?,
        role: parse_db_enum("turn role", &role_raw)?,
        content,
        status: parse_db_enum("turn status", &status_raw)?,
        created_at,
        completed_at,
    })
}

fn decode_event(row: &Row<'_>) -> Result<ThreadEvent, StorageError> {
    let seq_raw: i64 = row.get(0)?;
    let id_raw: String = row.get(1)?;
    let thread_id_raw: String = row.get(2)?;
    let turn_id_raw: String = row.get(3)?;
    let run_id_raw: Option<String> = row.get(4)?;
    let event_type: String = row.get(5)?;
    let payload_json: String = row.get(6)?;
    let occurred_at: String = row.get(7)?;

    let seq = parse_positive_safe_seq(seq_raw)?;
    let id = EventId::new(id_raw)?;
    let thread_id = ThreadId::new(thread_id_raw)?;
    let turn_id = TurnId::new(turn_id_raw)?;
    let run_id = run_id_raw.map(RunId::new).transpose()?;

    let kind: ThreadEventType = parse_db_enum("event type", &event_type)?;
    let payload = ThreadEventPayload::from_type_and_json(kind, &payload_json).map_err(|err| {
        StorageError::internal(format!("invalid stored event payload JSON: {err}"))
    })?;

    Ok(payload.into_thread_event(id, seq, thread_id, turn_id, run_id, occurred_at))
}

fn decode_approval(row: &Row<'_>) -> Result<ApprovalRequest, StorageError> {
    let id_raw: String = row.get(0)?;
    let thread_id_raw: String = row.get(1)?;
    let turn_id_raw: String = row.get(2)?;
    let tool_name: String = row.get(3)?;
    let summary: String = row.get(4)?;
    let risk_raw: String = row.get(5)?;
    let payload_json: String = row.get(6)?;
    let status_raw: String = row.get(7)?;
    let decision_reason: Option<String> = row.get(8)?;
    let created_at: String = row.get(9)?;
    let resolved_at: Option<String> = row.get(10)?;

    let payload: serde_json::Value = serde_json::from_str(&payload_json)
        .map_err(|err| StorageError::internal(format!("invalid approval payload JSON: {err}")))?;

    Ok(ApprovalRequest {
        id: ApprovalId::new(id_raw)?,
        thread_id: ThreadId::new(thread_id_raw)?,
        turn_id: TurnId::new(turn_id_raw)?,
        tool_name,
        summary,
        risk: parse_db_enum("approval risk", &risk_raw)?,
        payload,
        status: parse_db_enum("approval status", &status_raw)?,
        decision_reason,
        created_at,
        resolved_at,
    })
}

fn parse_positive_safe_seq(seq_raw: i64) -> Result<u64, StorageError> {
    if seq_raw < 1 {
        return Err(StorageError::internal(format!(
            "SQLite event seq must be >= 1, got {seq_raw}"
        )));
    }
    let seq = u64::try_from(seq_raw)
        .map_err(|_| StorageError::internal(format!("invalid negative event seq {seq_raw}")))?;
    validate_safe_u64(seq)?;
    Ok(seq)
}

// --- Repository implementations (executed exclusively on the dedicated SQLite worker thread) ---

pub(crate) fn get_system_meta(
    conn: &Connection,
    key: &str,
) -> Result<Option<SystemMetaRecord>, StorageError> {
    let mut stmt =
        conn.prepare_cached("SELECT key, value, updated_at FROM system_meta WHERE key = ?1")?;
    let row = stmt
        .query_row(params![key], |row| {
            Ok(SystemMetaRecord {
                key: row.get(0)?,
                value: row.get(1)?,
                updated_at: row.get(2)?,
            })
        })
        .optional()?;
    Ok(row)
}

pub(crate) fn set_system_meta(
    conn: &Connection,
    key: &str,
    value: &str,
    updated_at: &str,
) -> Result<(), StorageError> {
    if key.trim().is_empty() {
        return Err(StorageError::invalid_input(
            "system_meta key must not be empty",
        ));
    }
    let mut stmt = conn.prepare_cached(
        "INSERT INTO system_meta (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )?;
    stmt.execute(params![key, value, updated_at])?;
    Ok(())
}

pub(crate) fn list_system_meta(conn: &Connection) -> Result<Vec<SystemMetaRecord>, StorageError> {
    let mut stmt =
        conn.prepare_cached("SELECT key, value, updated_at FROM system_meta ORDER BY key ASC")?;
    let mut rows = stmt.query([])?;
    let mut out = Vec::new();
    while let Some(row) = rows.next()? {
        out.push(SystemMetaRecord {
            key: row.get(0)?,
            value: row.get(1)?,
            updated_at: row.get(2)?,
        });
    }
    Ok(out)
}

pub(crate) fn list_projects(conn: &Connection) -> Result<Vec<Project>, StorageError> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, name, directories_json, created_at, updated_at
         FROM projects
         ORDER BY updated_at DESC, id ASC",
    )?;
    let mut rows = stmt.query([])?;
    let mut out = Vec::new();
    while let Some(row) = rows.next()? {
        out.push(decode_project(row)?);
    }
    Ok(out)
}

pub(crate) fn get_project(
    conn: &Connection,
    id: &ProjectId,
) -> Result<Option<Project>, StorageError> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, name, directories_json, created_at, updated_at
         FROM projects WHERE id = ?1",
    )?;
    let mut rows = stmt.query(params![id.as_str()])?;
    match rows.next()? {
        Some(row) => Ok(Some(decode_project(row)?)),
        None => Ok(None),
    }
}

pub(crate) fn create_project(conn: &Connection, project: Project) -> Result<Project, StorageError> {
    let dirs_json = serde_json::to_string(&project.directories)
        .map_err(|err| StorageError::internal(format!("failed to encode directories: {err}")))?;
    let mut stmt = conn.prepare_cached(
        "INSERT INTO projects (id, name, directories_json, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    stmt.execute(params![
        project.id.as_str(),
        &project.name,
        dirs_json,
        &project.created_at,
        &project.updated_at,
    ])?;
    Ok(project)
}

pub(crate) fn update_project(
    conn: &Connection,
    id: &ProjectId,
    patch: ProjectPatch,
) -> Result<Option<Project>, StorageError> {
    let Some(mut existing) = get_project(conn, id)? else {
        return Ok(None);
    };
    if let Some(name) = patch.name {
        existing.name = name;
    }
    if let Some(directories) = patch.directories {
        existing.directories = directories;
    }
    existing.updated_at = patch.updated_at;

    let dirs_json = serde_json::to_string(&existing.directories)
        .map_err(|err| StorageError::internal(format!("failed to encode directories: {err}")))?;
    let mut stmt = conn.prepare_cached(
        "UPDATE projects SET name = ?2, directories_json = ?3, updated_at = ?4 WHERE id = ?1",
    )?;
    stmt.execute(params![
        existing.id.as_str(),
        &existing.name,
        dirs_json,
        &existing.updated_at,
    ])?;
    Ok(Some(existing))
}

pub(crate) fn delete_project(conn: &Connection, id: &ProjectId) -> Result<bool, StorageError> {
    let mut stmt = conn.prepare_cached("DELETE FROM projects WHERE id = ?1")?;
    let changes = stmt.execute(params![id.as_str()])?;
    Ok(changes > 0)
}

pub(crate) fn list_threads(
    conn: &Connection,
    project_id: Option<&ProjectId>,
) -> Result<Vec<Thread>, StorageError> {
    let mut out = Vec::new();
    match project_id {
        Some(pid) => {
            let mut stmt = conn.prepare_cached(
                "SELECT id, project_id, title, agent_driver, model, status, created_at, updated_at
                 FROM threads WHERE project_id = ?1
                 ORDER BY updated_at DESC, id ASC",
            )?;
            let mut rows = stmt.query(params![pid.as_str()])?;
            while let Some(row) = rows.next()? {
                out.push(decode_thread(row)?);
            }
        }
        None => {
            let mut stmt = conn.prepare_cached(
                "SELECT id, project_id, title, agent_driver, model, status, created_at, updated_at
                 FROM threads
                 ORDER BY updated_at DESC, id ASC",
            )?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                out.push(decode_thread(row)?);
            }
        }
    }
    Ok(out)
}

pub(crate) fn get_thread(conn: &Connection, id: &ThreadId) -> Result<Option<Thread>, StorageError> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, project_id, title, agent_driver, model, status, created_at, updated_at
         FROM threads WHERE id = ?1",
    )?;
    let mut rows = stmt.query(params![id.as_str()])?;
    match rows.next()? {
        Some(row) => Ok(Some(decode_thread(row)?)),
        None => Ok(None),
    }
}

pub(crate) fn create_thread(conn: &Connection, thread: Thread) -> Result<Thread, StorageError> {
    let mut stmt = conn.prepare_cached(
        "INSERT INTO threads (id, project_id, title, agent_driver, model, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
    )?;
    stmt.execute(params![
        thread.id.as_str(),
        thread.project_id.as_ref().map(ProjectId::as_str),
        &thread.title,
        &thread.agent_driver,
        thread.model.as_deref(),
        thread.status.as_str(),
        &thread.created_at,
        &thread.updated_at,
    ])?;
    Ok(thread)
}

pub(crate) fn update_thread_status(
    conn: &Connection,
    id: &ThreadId,
    status: ThreadStatus,
    updated_at: &str,
) -> Result<Option<Thread>, StorageError> {
    let mut stmt =
        conn.prepare_cached("UPDATE threads SET status = ?2, updated_at = ?3 WHERE id = ?1")?;
    let changes = stmt.execute(params![id.as_str(), status.as_str(), updated_at])?;
    if changes == 0 {
        return Ok(None);
    }
    get_thread(conn, id)
}

pub(crate) fn delete_thread(conn: &Connection, id: &ThreadId) -> Result<bool, StorageError> {
    let mut stmt = conn.prepare_cached("DELETE FROM threads WHERE id = ?1")?;
    let changes = stmt.execute(params![id.as_str()])?;
    Ok(changes > 0)
}

pub(crate) fn create_turn_pair(
    conn: &mut Connection,
    input: CreateTurnPairInput,
) -> Result<(), StorageError> {
    if input.user_turn.thread_id != input.assistant_turn.thread_id {
        return Err(StorageError::invalid_input(
            "user_turn and assistant_turn must belong to the same thread_id",
        ));
    }

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    {
        let mut insert_stmt = tx.prepare_cached(
            "INSERT INTO turns (id, thread_id, role, content, status, run_id, idempotency_key, created_at, completed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        )?;

        insert_stmt.execute(params![
            input.user_turn.id.as_str(),
            input.user_turn.thread_id.as_str(),
            input.user_turn.role.as_str(),
            &input.user_turn.content,
            input.user_turn.status.as_str(),
            input.run_id.as_str(),
            input.idempotency_key.as_str(),
            &input.user_turn.created_at,
            input.user_turn.completed_at.as_deref(),
        ])?;

        insert_stmt.execute(params![
            input.assistant_turn.id.as_str(),
            input.assistant_turn.thread_id.as_str(),
            input.assistant_turn.role.as_str(),
            &input.assistant_turn.content,
            input.assistant_turn.status.as_str(),
            input.run_id.as_str(),
            Option::<&str>::None,
            &input.assistant_turn.created_at,
            input.assistant_turn.completed_at.as_deref(),
        ])?;
    }
    tx.commit()?;
    Ok(())
}

pub(crate) fn find_turn_pair_by_idempotency_key(
    conn: &Connection,
    thread_id: &ThreadId,
    idempotency_key: &IdempotencyKey,
) -> Result<Option<IdempotentTurnPair>, StorageError> {
    let mut user_stmt = conn.prepare_cached(
        "SELECT id, thread_id, role, content, status, created_at, completed_at, run_id
         FROM turns WHERE thread_id = ?1 AND idempotency_key = ?2",
    )?;
    let mut user_rows = user_stmt.query(params![thread_id.as_str(), idempotency_key.as_str()])?;
    let Some(user_row) = user_rows.next()? else {
        return Ok(None);
    };
    let user_turn = decode_turn(user_row)?;
    let run_id_raw: Option<String> = user_row.get(7)?;
    let Some(run_id_str) = run_id_raw else {
        return Ok(None);
    };
    let run_id = RunId::new(run_id_str)?;

    let mut asst_stmt = conn.prepare_cached(
        "SELECT id, thread_id, role, content, status, created_at, completed_at
         FROM turns WHERE thread_id = ?1 AND run_id = ?2 AND role = 'assistant'",
    )?;
    let mut asst_rows = asst_stmt.query(params![thread_id.as_str(), run_id.as_str()])?;
    let Some(asst_row) = asst_rows.next()? else {
        return Ok(None);
    };
    let assistant_turn = decode_turn(asst_row)?;

    Ok(Some(IdempotentTurnPair {
        user_turn,
        assistant_turn,
        run_id,
        idempotency_key: idempotency_key.clone(),
    }))
}

pub(crate) fn list_turns_by_thread(
    conn: &Connection,
    thread_id: &ThreadId,
) -> Result<Vec<Turn>, StorageError> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, thread_id, role, content, status, created_at, completed_at
         FROM turns WHERE thread_id = ?1
         ORDER BY created_at ASC, id ASC",
    )?;
    let mut rows = stmt.query(params![thread_id.as_str()])?;
    let mut out = Vec::new();
    while let Some(row) = rows.next()? {
        out.push(decode_turn(row)?);
    }
    Ok(out)
}

pub(crate) fn update_assistant_turn(
    conn: &Connection,
    turn_id: &TurnId,
    patch: AssistantTurnPatch,
) -> Result<Option<Turn>, StorageError> {
    let existing = {
        let mut stmt = conn.prepare_cached(
            "SELECT id, thread_id, role, content, status, created_at, completed_at
             FROM turns WHERE id = ?1",
        )?;
        let mut rows = stmt.query(params![turn_id.as_str()])?;
        match rows.next()? {
            Some(row) => decode_turn(row)?,
            None => return Ok(None),
        }
    };

    let next_content = patch.content.unwrap_or(existing.content);
    let next_status = patch.status.unwrap_or(existing.status);
    let next_completed_at = match patch.completed_at {
        Some(val) => val,
        None => existing.completed_at,
    };

    let mut stmt = conn.prepare_cached(
        "UPDATE turns SET content = ?2, status = ?3, completed_at = ?4 WHERE id = ?1",
    )?;
    stmt.execute(params![
        turn_id.as_str(),
        &next_content,
        next_status.as_str(),
        next_completed_at.as_deref(),
    ])?;

    Ok(Some(Turn {
        id: existing.id,
        thread_id: existing.thread_id,
        role: existing.role,
        content: next_content,
        status: next_status,
        created_at: existing.created_at,
        completed_at: next_completed_at,
    }))
}

pub(crate) fn append_event(
    conn: &Connection,
    input: AppendThreadEventInput,
) -> Result<ThreadEvent, StorageError> {
    let event_type = input.payload.type_name();
    let payload_json = input
        .payload
        .to_json_string()
        .map_err(|err| StorageError::internal(format!("event serialization failed: {err}")))?;

    let mut stmt = conn.prepare_cached(
        "INSERT INTO events (id, thread_id, turn_id, run_id, type, payload_json, occurred_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         RETURNING seq",
    )?;
    let seq_raw: i64 = stmt.query_row(
        params![
            input.id.as_str(),
            input.thread_id.as_str(),
            input.turn_id.as_str(),
            input.run_id.as_ref().map(RunId::as_str),
            event_type,
            payload_json,
            &input.occurred_at,
        ],
        |row| row.get(0),
    )?;
    let seq = parse_positive_safe_seq(seq_raw)?;

    Ok(input.payload.into_thread_event(
        input.id,
        seq,
        input.thread_id,
        input.turn_id,
        input.run_id,
        input.occurred_at,
    ))
}

pub(crate) fn list_events_after_seq(
    conn: &Connection,
    thread_id: &ThreadId,
    last_seq: u64,
    limit: Option<u32>,
) -> Result<Vec<ThreadEvent>, StorageError> {
    validate_safe_u64(last_seq)?;
    if limit == Some(0) {
        return Err(StorageError::invalid_input(
            "event limit must be at least 1",
        ));
    }
    let last_seq_i64 = i64::try_from(last_seq)
        .map_err(|_| StorageError::invalid_input("last_seq exceeds SQLite integer range"))?;

    let mut out = Vec::new();
    match limit {
        Some(lim) => {
            let mut stmt = conn.prepare_cached(
                "SELECT seq, id, thread_id, turn_id, run_id, type, payload_json, occurred_at
                 FROM events WHERE thread_id = ?1 AND seq > ?2
                 ORDER BY seq ASC
                 LIMIT ?3",
            )?;
            let mut rows = stmt.query(params![thread_id.as_str(), last_seq_i64, i64::from(lim)])?;
            while let Some(row) = rows.next()? {
                out.push(decode_event(row)?);
            }
        }
        None => {
            let mut stmt = conn.prepare_cached(
                "SELECT seq, id, thread_id, turn_id, run_id, type, payload_json, occurred_at
                 FROM events WHERE thread_id = ?1 AND seq > ?2
                 ORDER BY seq ASC",
            )?;
            let mut rows = stmt.query(params![thread_id.as_str(), last_seq_i64])?;
            while let Some(row) = rows.next()? {
                out.push(decode_event(row)?);
            }
        }
    }
    Ok(out)
}

pub(crate) fn get_latest_event_seq(
    conn: &Connection,
    thread_id: &ThreadId,
) -> Result<u64, StorageError> {
    let mut stmt =
        conn.prepare_cached("SELECT COALESCE(MAX(seq), 0) FROM events WHERE thread_id = ?1")?;
    let raw: i64 = stmt.query_row(params![thread_id.as_str()], |row| row.get(0))?;
    if raw < 0 {
        return Err(StorageError::internal(format!(
            "unexpected negative latest seq {raw}"
        )));
    }
    let seq = u64::try_from(raw)
        .map_err(|_| StorageError::internal(format!("invalid latest seq {raw}")))?;
    validate_safe_u64(seq)?;
    Ok(seq)
}

pub(crate) fn create_approval(
    conn: &Connection,
    approval: ApprovalRequest,
) -> Result<ApprovalRequest, StorageError> {
    let payload_json = serde_json::to_string(&approval.payload).map_err(|err| {
        StorageError::internal(format!("failed to serialize approval payload: {err}"))
    })?;
    let mut stmt = conn.prepare_cached(
        "INSERT INTO approvals
         (id, thread_id, turn_id, tool_name, summary, risk, payload_json, status, decision_reason, created_at, resolved_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
    )?;
    stmt.execute(params![
        approval.id.as_str(),
        approval.thread_id.as_str(),
        approval.turn_id.as_str(),
        &approval.tool_name,
        &approval.summary,
        approval.risk.as_str(),
        payload_json,
        approval.status.as_str(),
        approval.decision_reason.as_deref(),
        &approval.created_at,
        approval.resolved_at.as_deref(),
    ])?;
    Ok(approval)
}

pub(crate) fn get_approval(
    conn: &Connection,
    id: &ApprovalId,
) -> Result<Option<ApprovalRequest>, StorageError> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, thread_id, turn_id, tool_name, summary, risk, payload_json, status, decision_reason, created_at, resolved_at
         FROM approvals WHERE id = ?1",
    )?;
    let mut rows = stmt.query(params![id.as_str()])?;
    match rows.next()? {
        Some(row) => Ok(Some(decode_approval(row)?)),
        None => Ok(None),
    }
}

pub(crate) fn list_pending_approvals(
    conn: &Connection,
    thread_id: Option<&ThreadId>,
) -> Result<Vec<ApprovalRequest>, StorageError> {
    let mut out = Vec::new();
    match thread_id {
        Some(tid) => {
            let mut stmt = conn.prepare_cached(
                "SELECT id, thread_id, turn_id, tool_name, summary, risk, payload_json, status, decision_reason, created_at, resolved_at
                 FROM approvals WHERE status = 'pending' AND thread_id = ?1
                 ORDER BY created_at ASC, id ASC",
            )?;
            let mut rows = stmt.query(params![tid.as_str()])?;
            while let Some(row) = rows.next()? {
                out.push(decode_approval(row)?);
            }
        }
        None => {
            let mut stmt = conn.prepare_cached(
                "SELECT id, thread_id, turn_id, tool_name, summary, risk, payload_json, status, decision_reason, created_at, resolved_at
                 FROM approvals WHERE status = 'pending'
                 ORDER BY created_at ASC, id ASC",
            )?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                out.push(decode_approval(row)?);
            }
        }
    }
    Ok(out)
}

pub(crate) fn resolve_approval(
    conn: &Connection,
    input: ResolveApprovalInput,
) -> Result<Option<ApprovalRequest>, StorageError> {
    let mut stmt = conn.prepare_cached(
        "UPDATE approvals
         SET status = ?2, decision_reason = ?3, resolved_at = ?4
         WHERE id = ?1 AND status = 'pending'",
    )?;
    let changes = stmt.execute(params![
        input.id.as_str(),
        input.decision.as_str(),
        input.reason.as_deref(),
        &input.resolved_at,
    ])?;
    if changes == 0 {
        return Ok(None);
    }
    get_approval(conn, &input.id)
}

pub(crate) fn count_pending_approvals(conn: &Connection) -> Result<u64, StorageError> {
    let mut stmt =
        conn.prepare_cached("SELECT COUNT(*) FROM approvals WHERE status = 'pending'")?;
    let count: i64 = stmt.query_row([], |row| row.get(0))?;
    u64::try_from(count)
        .map_err(|_| StorageError::internal(format!("negative pending approval count {count}")))
}

pub(crate) fn recover_orphaned_state(
    conn: &mut Connection,
    recovered_at: &str,
    denial_reason: &str,
) -> Result<OrphanRecoveryReport, StorageError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let interrupted_threads = tx.execute(
        "UPDATE threads SET status = 'interrupted', updated_at = ?1
         WHERE status IN ('running', 'waiting_approval')",
        params![recovered_at],
    )?;
    let interrupted_turns = tx.execute(
        "UPDATE turns SET status = 'interrupted', completed_at = ?1
         WHERE status IN ('pending', 'streaming', 'waiting_approval')",
        params![recovered_at],
    )?;
    let denied_approvals = tx.execute(
        "UPDATE approvals SET status = 'denied', decision_reason = ?2, resolved_at = ?1
         WHERE status = 'pending'",
        params![recovered_at, denial_reason],
    )?;
    tx.commit()?;

    Ok(OrphanRecoveryReport {
        interrupted_threads: interrupted_threads as u64,
        interrupted_turns: interrupted_turns as u64,
        denied_approvals: denied_approvals as u64,
    })
}

pub(crate) fn record_managed_process(
    conn: &Connection,
    incarnation: &maltor_process::ProcessIncarnation,
    created_at: &str,
) -> Result<(), StorageError> {
    let pid = i64::from(incarnation.pid);
    let pgid = incarnation.pgid.map(i64::from);
    let executable = incarnation.executable.to_string_lossy().into_owned();
    let started_at_unix_ms = i64::try_from(incarnation.started_at_unix_ms).unwrap_or(i64::MAX);
    conn.execute(
        "INSERT INTO managed_processes (spawn_token, pid, pgid, executable, started_at_unix_ms, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(spawn_token) DO UPDATE SET
            pid = excluded.pid,
            pgid = excluded.pgid,
            executable = excluded.executable,
            started_at_unix_ms = excluded.started_at_unix_ms,
            created_at = excluded.created_at",
        params![
            incarnation.spawn_token,
            pid,
            pgid,
            executable,
            started_at_unix_ms,
            created_at,
        ],
    )?;
    Ok(())
}

pub(crate) fn list_managed_processes(
    conn: &Connection,
) -> Result<Vec<maltor_process::ProcessIncarnation>, StorageError> {
    let mut stmt = conn.prepare_cached(
        "SELECT spawn_token, pid, pgid, executable, started_at_unix_ms
         FROM managed_processes
         ORDER BY created_at ASC, spawn_token ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        let spawn_token: String = row.get(0)?;
        let pid_raw: i64 = row.get(1)?;
        let pgid_raw: Option<i64> = row.get(2)?;
        let executable_raw: String = row.get(3)?;
        let started_raw: i64 = row.get(4)?;
        Ok((spawn_token, pid_raw, pgid_raw, executable_raw, started_raw))
    })?;

    let mut out = Vec::new();
    for row in rows {
        let (spawn_token, pid_raw, pgid_raw, executable_raw, started_raw) = row?;
        let Ok(pid) = u32::try_from(pid_raw) else {
            continue;
        };
        let pgid = pgid_raw.and_then(|v| u32::try_from(v).ok());
        let started_at_unix_ms = u64::try_from(started_raw).unwrap_or(0);
        out.push(maltor_process::ProcessIncarnation {
            pid,
            pgid,
            executable: std::path::PathBuf::from(executable_raw),
            started_at_unix_ms,
            spawn_token,
        });
    }
    Ok(out)
}

pub(crate) fn delete_managed_process(
    conn: &Connection,
    spawn_token: &str,
) -> Result<bool, StorageError> {
    let affected = conn.execute(
        "DELETE FROM managed_processes WHERE spawn_token = ?1",
        params![spawn_token],
    )?;
    Ok(affected > 0)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use crate::storage::migrations::run_migrations_with_backup;

    #[test]
    fn find_turn_pair_scopes_assistant_lookup_to_thread_id() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        run_migrations_with_backup(&mut conn, None, None, None).unwrap();

        let now = "2026-12-26T12:00:00Z";
        let thr_a = ThreadId::new("thr-a").unwrap();
        let thr_b = ThreadId::new("thr-b").unwrap();
        let shared_run = RunId::new("run-shared").unwrap();
        let idem = IdempotencyKey::new("idem-a").unwrap();

        for tid in [&thr_a, &thr_b] {
            create_thread(
                &conn,
                Thread {
                    id: tid.clone(),
                    project_id: None,
                    title: "t".to_owned(),
                    agent_driver: "acp-v1".to_owned(),
                    model: None,
                    status: ThreadStatus::Idle,
                    created_at: now.to_owned(),
                    updated_at: now.to_owned(),
                },
            )
            .unwrap();
        }

        // Thread A has only a user turn with run-shared; Thread B has an assistant turn with run-shared.
        conn.execute(
            "INSERT INTO turns (id, thread_id, role, content, status, run_id, idempotency_key, created_at, completed_at)
             VALUES (?1, ?2, 'user', 'hello', 'completed', ?3, ?4, ?5, ?5)",
            params!["turn-u-a", thr_a.as_str(), shared_run.as_str(), idem.as_str(), now],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO turns (id, thread_id, role, content, status, run_id, idempotency_key, created_at, completed_at)
             VALUES (?1, ?2, 'assistant', 'wrong-thread', 'completed', ?3, NULL, ?4, ?4)",
            params!["turn-a-b", thr_b.as_str(), shared_run.as_str(), now],
        )
        .unwrap();

        let found = find_turn_pair_by_idempotency_key(&conn, &thr_a, &idem).unwrap();
        assert!(
            found.is_none(),
            "assistant turn lookup must not cross thread_id boundaries"
        );
    }
}
