//! Thread lifecycle, idempotent turn submission, interrupt, and cursor event replay service.

use maltor_contract::errors::{DomainError, ErrorCode};
use maltor_contract::events::thread::{ThreadStatus, TurnRole, TurnStatus};
use maltor_contract::ids::{RunId, ThreadId, TurnId};
use maltor_contract::rpc::threads::{
    Thread, ThreadCreateInput, ThreadGetOutput, ThreadInterruptOutput, ThreadListEventsOutput,
    ThreadListEventsQuery, ThreadListOutput, ThreadListQuery, ThreadSendMessageInput,
    ThreadSendMessageOutput, Turn,
};
use uuid::Uuid;

use crate::domains::runs::{RunsCoordinator, StartRunInput};
use crate::domains::{contract_err, idempotency_conflict, invalid_input, not_found, storage_err};
use crate::storage::{CreateTurnPairInput, StorageClient};
use crate::time::now_utc_iso8601;

/// Default agent protocol driver attached to newly created threads.
pub const DEFAULT_AGENT_DRIVER: &str = "acp-v1";

fn validate_trimmed_field(
    field: &str,
    raw: &str,
    min: usize,
    max: usize,
) -> Result<String, DomainError> {
    let trimmed = raw.trim();
    if trimmed.len() < min || trimmed.len() > max {
        return Err(invalid_input(format!(
            "{field} must be between {min} and {max} non-whitespace characters"
        )));
    }
    Ok(trimmed.to_owned())
}

/// Domain service managing conversation threads, turn pairs, and sequenced event queries.
#[derive(Clone)]
pub struct ThreadsService {
    storage: StorageClient,
    runs: RunsCoordinator,
    default_agent_driver: String,
}

impl ThreadsService {
    #[must_use]
    pub fn new(
        storage: StorageClient,
        runs: RunsCoordinator,
        default_agent_driver: impl Into<String>,
    ) -> Self {
        Self {
            storage,
            runs,
            default_agent_driver: default_agent_driver.into(),
        }
    }

    pub async fn list(&self, query: ThreadListQuery) -> Result<ThreadListOutput, DomainError> {
        let threads = self
            .storage
            .list_threads(query.project_id)
            .await
            .map_err(storage_err)?;
        Ok(ThreadListOutput { threads })
    }

    pub async fn create(&self, input: ThreadCreateInput) -> Result<Thread, DomainError> {
        let title = validate_trimmed_field("thread title", &input.title, 1, 200)?;
        let agent_driver = match input.agent_driver {
            Some(raw) => validate_trimmed_field("agentDriver", &raw, 1, 64)?,
            None => self.default_agent_driver.clone(),
        };
        let model = match input.model {
            Some(raw) => Some(validate_trimmed_field("model", &raw, 1, 128)?),
            None => None,
        };

        if let Some(project_id) = input.project_id.as_ref()
            && self
                .storage
                .get_project(project_id)
                .await
                .map_err(storage_err)?
                .is_none()
        {
            return Err(not_found(format!("Project \"{project_id}\" not found")));
        }

        let timestamp = now_utc_iso8601();
        let thread = Thread {
            id: ThreadId::new(format!("thd-{}", Uuid::new_v4())).map_err(contract_err)?,
            project_id: input.project_id,
            title,
            agent_driver,
            model,
            status: ThreadStatus::Idle,
            created_at: timestamp.clone(),
            updated_at: timestamp,
        };

        self.storage
            .create_thread(thread)
            .await
            .map_err(storage_err)
    }

    pub async fn get(&self, thread_id: &ThreadId) -> Result<ThreadGetOutput, DomainError> {
        let thread = self.require_thread(thread_id).await?;
        let turns = self
            .storage
            .list_turns_by_thread(thread_id)
            .await
            .map_err(storage_err)?;
        let pending_approvals = self
            .storage
            .list_pending_approvals(Some(thread_id.clone()))
            .await
            .map_err(storage_err)?;
        Ok(ThreadGetOutput {
            thread,
            turns,
            pending_approvals,
        })
    }

    pub async fn send_message(
        &self,
        thread_id: &ThreadId,
        input: ThreadSendMessageInput,
    ) -> Result<ThreadSendMessageOutput, DomainError> {
        if input.content.is_empty() || input.content.len() > 100_000 {
            return Err(invalid_input(
                "message content length must be between 1 and 100000 bytes",
            ));
        }

        let thread = self.require_thread(thread_id).await?;

        // Durable idempotency check BEFORE active-run conflict guard so retries
        // of an in-flight or completed send_message always replay cleanly.
        if let Some(existing) = self
            .storage
            .find_turn_pair_by_idempotency_key(thread_id, &input.idempotency_key)
            .await
            .map_err(storage_err)?
        {
            if existing.user_turn.content != input.content {
                return Err(idempotency_conflict(
                    "Idempotency key already used with different message content",
                ));
            }
            return Ok(ThreadSendMessageOutput {
                thread_id: thread_id.clone(),
                user_turn: existing.user_turn,
                assistant_turn: existing.assistant_turn,
                run_id: existing.run_id,
                idempotency_key: existing.idempotency_key,
            });
        }

        let reservation = match self.runs.try_reserve_thread(thread_id) {
            Ok(res) => res,
            Err(err) => {
                // Re-check idempotency in case a concurrent identical request just reserved
                // and persisted the turn pair between our initial lookup and reservation.
                if let Some(existing) = self
                    .storage
                    .find_turn_pair_by_idempotency_key(thread_id, &input.idempotency_key)
                    .await
                    .map_err(storage_err)?
                {
                    if existing.user_turn.content != input.content {
                        return Err(idempotency_conflict(
                            "Idempotency key already used with different message content",
                        ));
                    }
                    return Ok(ThreadSendMessageOutput {
                        thread_id: thread_id.clone(),
                        user_turn: existing.user_turn,
                        assistant_turn: existing.assistant_turn,
                        run_id: existing.run_id,
                        idempotency_key: existing.idempotency_key,
                    });
                }
                return Err(err);
            }
        };

        let project = match thread.project_id.as_ref() {
            Some(pid) => self.storage.get_project(pid).await.map_err(storage_err)?,
            None => None,
        };

        let created_at = now_utc_iso8601();
        let run_id = RunId::new(format!("run-{}", Uuid::new_v4())).map_err(contract_err)?;
        let user_turn = Turn {
            id: TurnId::new(format!("turn-{}", Uuid::new_v4())).map_err(contract_err)?,
            thread_id: thread_id.clone(),
            role: TurnRole::User,
            content: input.content.clone(),
            status: TurnStatus::Completed,
            created_at: created_at.clone(),
            completed_at: Some(created_at.clone()),
        };
        let assistant_turn = Turn {
            id: TurnId::new(format!("turn-{}", Uuid::new_v4())).map_err(contract_err)?,
            thread_id: thread_id.clone(),
            role: TurnRole::Assistant,
            content: String::new(),
            status: TurnStatus::Pending,
            created_at,
            completed_at: None,
        };

        if let Err(err) = self
            .storage
            .create_turn_pair(CreateTurnPairInput {
                user_turn: user_turn.clone(),
                assistant_turn: assistant_turn.clone(),
                run_id: run_id.clone(),
                idempotency_key: input.idempotency_key.clone(),
            })
            .await
        {
            // Release reservation immediately before re-checking for a concurrent duplicate race.
            drop(reservation);
            if err.error_code() == ErrorCode::Conflict
                && let Some(raced) = self
                    .storage
                    .find_turn_pair_by_idempotency_key(thread_id, &input.idempotency_key)
                    .await
                    .map_err(storage_err)?
            {
                if raced.user_turn.content != input.content {
                    return Err(idempotency_conflict(
                        "Idempotency key already used with different message content",
                    ));
                }
                return Ok(ThreadSendMessageOutput {
                    thread_id: thread_id.clone(),
                    user_turn: raced.user_turn,
                    assistant_turn: raced.assistant_turn,
                    run_id: raced.run_id,
                    idempotency_key: raced.idempotency_key,
                });
            }
            return Err(storage_err(err));
        }

        self.runs
            .start_run(
                reservation,
                StartRunInput {
                    thread,
                    project,
                    user_turn: user_turn.clone(),
                    assistant_turn: assistant_turn.clone(),
                    run_id: run_id.clone(),
                },
            )
            .await?;

        Ok(ThreadSendMessageOutput {
            thread_id: thread_id.clone(),
            user_turn,
            assistant_turn,
            run_id,
            idempotency_key: input.idempotency_key,
        })
    }

    pub async fn interrupt(
        &self,
        thread_id: &ThreadId,
    ) -> Result<ThreadInterruptOutput, DomainError> {
        let _ = self.require_thread(thread_id).await?;
        let interrupted = self.runs.interrupt_thread(thread_id).await?;
        let reloaded = self.require_thread(thread_id).await?;
        Ok(ThreadInterruptOutput {
            thread_id: thread_id.clone(),
            interrupted,
            status: reloaded.status,
        })
    }

    pub async fn list_events(
        &self,
        thread_id: &ThreadId,
        query: ThreadListEventsQuery,
    ) -> Result<ThreadListEventsOutput, DomainError> {
        let _ = self.require_thread(thread_id).await?;
        if let Some(limit) = query.limit
            && !(1..=1000).contains(&limit)
        {
            return Err(invalid_input("event limit must be between 1 and 1000"));
        }
        let events = self
            .storage
            .list_events_after_seq(thread_id, query.last_seq.unwrap_or(0), query.limit)
            .await
            .map_err(storage_err)?;
        let latest_seq = self
            .storage
            .get_latest_event_seq(thread_id)
            .await
            .map_err(storage_err)?;
        Ok(ThreadListEventsOutput {
            thread_id: thread_id.clone(),
            events,
            latest_seq,
        })
    }

    async fn require_thread(&self, thread_id: &ThreadId) -> Result<Thread, DomainError> {
        self.storage
            .get_thread(thread_id)
            .await
            .map_err(storage_err)?
            .ok_or_else(|| not_found(format!("Thread \"{thread_id}\" not found")))
    }
}
