use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use utoipa::openapi::RefOr;
use utoipa::openapi::path::Operation;
use utoipa::openapi::schema::{
    AdditionalProperties, ArrayItems, KnownFormat, Object, Schema, SchemaFormat,
};
use utoipa::{Modify, Number, OpenApi};

use crate::desktop::{
    DesktopBeforeQuitStatus, DesktopConfirmDialogOptions, DesktopConfirmDialogType,
    DesktopDocumentState, DesktopHexColor, DesktopLoginItemState, DesktopNotificationClickPayload,
    DesktopNotificationPayload, DesktopOpenTarget, DesktopPlatform, DesktopProgressBarMode,
    DesktopProgressBarState, DesktopShellCommand, DesktopThemeSource, DesktopWindowState,
    LocalDaemonCredentials,
};
use crate::errors::{ContractError, DomainErrorEnvelope, ErrorCode};
use crate::events::thread::{
    ApprovalDecision, ApprovalRequest, ApprovalRequestedEventPayload, ApprovalResolvedEventPayload,
    ApprovalRisk, ApprovalStatus, TextDeltaEventPayload, ThinkingDeltaEventPayload, ThreadEvent,
    ThreadEventType, ThreadStatus, ToolCallEventPayload, ToolResultEventPayload,
    TurnCompletedEventPayload, TurnFailedEventPayload, TurnRole, TurnStartedEventPayload,
    TurnStatus,
};
use crate::events::ws::{
    ApprovalUpdatedEventType, HostConnectionState, HostStatusPayload, PtyOutputPayload,
    WsApprovalUpdatedEnvelope, WsApprovalUpdatedPayload, WsChannel, WsClientFrame,
    WsServerControlFrame, WsServerEventEnvelope, WsThreadEventEnvelope,
};
use crate::ids::{
    ApprovalId, DaemonInstanceId, EventId, HostId, IdempotencyKey, ProjectId, RunId, SessionId,
    ThreadId, TurnId,
};
use crate::rpc::approvals::{
    ApprovalListPendingOutput, ApprovalListPendingQuery, ApprovalResolveInput,
};
use crate::rpc::projects::{
    Project, ProjectCreateInput, ProjectDeleteOutput, ProjectListOutput, ProjectUpdateInput,
};
use crate::rpc::system::{
    SystemCapabilities, SystemEchoInput, SystemEchoOutput, SystemHealthOutput, SystemInfoOutput,
};
use crate::rpc::threads::{
    Thread, ThreadCreateInput, ThreadGetOutput, ThreadInterruptOutput, ThreadListEventsOutput,
    ThreadListEventsQuery, ThreadListOutput, ThreadListQuery, ThreadSendMessageInput,
    ThreadSendMessageOutput, Turn,
};
use crate::validation::MAX_SAFE_INTEGER;

/// Sets `additionalProperties: false` on fail-closed schemas so generated JSON Schema / Zod v4
/// validators reject legacy fields (such as `afterSeq`) identically to Rust `deny_unknown_fields`.
struct StrictClosedSchemasModifier;

impl StrictClosedSchemasModifier {
    fn lock_object(obj: &mut Object) {
        obj.additional_properties = Some(Box::new(AdditionalProperties::FreeForm(false)));
    }

    fn lock_schema(schema: &mut Schema) {
        match schema {
            Schema::Object(obj) => Self::lock_object(obj),
            Schema::OneOf(one_of) => {
                for item in &mut one_of.items {
                    if let utoipa::openapi::RefOr::T(inner) = item {
                        Self::lock_schema(inner);
                    }
                }
            }
            Schema::AnyOf(any_of) => {
                for item in &mut any_of.items {
                    if let utoipa::openapi::RefOr::T(inner) = item {
                        Self::lock_schema(inner);
                    }
                }
            }
            _ => {}
        }
    }
}

impl Modify for StrictClosedSchemasModifier {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        const STRICT_SCHEMAS: &[&str] = &[
            "WsClientFrame",
            "WsServerControlFrame",
            "ThreadEvent",
            "ThreadListEventsQuery",
            "ThreadListQuery",
            "ApprovalListPendingQuery",
            "DesktopOpenTarget",
        ];
        if let Some(components) = openapi.components.as_mut() {
            for name in STRICT_SCHEMAS {
                if let Some(utoipa::openapi::RefOr::T(schema)) = components.schemas.get_mut(*name) {
                    Self::lock_schema(schema);
                }
            }
        }
    }
}

/// Normalizes 64-bit integer OpenAPI schemas (`int64`/`uint64`) to JSON safe integers
/// (`0..=9_007_199_254_740_991` without `format`) so downstream Zod v4 codegen emits `number`
/// instead of `BigInt`.
struct SafeIntegerSchemasModifier;

impl SafeIntegerSchemasModifier {
    fn max_safe_number() -> Number {
        usize::try_from(MAX_SAFE_INTEGER)
            .map(Number::UInt)
            .unwrap_or_else(|_| Number::Float(MAX_SAFE_INTEGER as f64))
    }

    fn is_64bit_integer_format(format: &SchemaFormat) -> bool {
        match format {
            SchemaFormat::KnownFormat(KnownFormat::Int64) => true,
            SchemaFormat::Custom(raw) => raw == "int64" || raw == "uint64",
            _ => false,
        }
    }

    fn normalize_schema(schema: &mut Schema) {
        match schema {
            Schema::Object(obj) => {
                if obj
                    .format
                    .as_ref()
                    .is_some_and(Self::is_64bit_integer_format)
                {
                    obj.format = None;
                    if obj.minimum.is_none() {
                        obj.minimum = Some(Number::UInt(0));
                    }
                    obj.maximum = Some(Self::max_safe_number());
                }
                for prop in obj.properties.values_mut() {
                    if let RefOr::T(inner) = prop {
                        Self::normalize_schema(inner);
                    }
                }
                if let Some(AdditionalProperties::RefOr(RefOr::T(inner))) =
                    obj.additional_properties.as_deref_mut()
                {
                    Self::normalize_schema(inner);
                }
            }
            Schema::Array(arr) => {
                if let ArrayItems::RefOrSchema(inner) = &mut arr.items
                    && let RefOr::T(schema) = inner.as_mut()
                {
                    Self::normalize_schema(schema);
                }
            }
            Schema::OneOf(one_of) => {
                for item in &mut one_of.items {
                    if let RefOr::T(inner) = item {
                        Self::normalize_schema(inner);
                    }
                }
            }
            Schema::AllOf(all_of) => {
                for item in &mut all_of.items {
                    if let RefOr::T(inner) = item {
                        Self::normalize_schema(inner);
                    }
                }
            }
            Schema::AnyOf(any_of) => {
                for item in &mut any_of.items {
                    if let RefOr::T(inner) = item {
                        Self::normalize_schema(inner);
                    }
                }
            }
            _ => {}
        }
    }

    fn normalize_content<'a>(
        content: impl IntoIterator<Item = &'a mut RefOr<utoipa::openapi::Content>>,
    ) {
        for item in content {
            if let RefOr::T(media) = item
                && let Some(RefOr::T(schema)) = media.schema.as_mut()
            {
                Self::normalize_schema(schema);
            }
        }
    }

    fn normalize_operation(op: &mut Operation) {
        if let Some(params) = op.parameters.as_mut() {
            for param in params {
                if let RefOr::T(p) = param
                    && let Some(RefOr::T(schema)) = p.schema.as_mut()
                {
                    Self::normalize_schema(schema);
                }
            }
        }
        if let Some(RefOr::T(body)) = op.request_body.as_mut() {
            Self::normalize_content(body.content.values_mut());
        }
        for response in op.responses.responses.values_mut() {
            if let RefOr::T(resp) = response {
                Self::normalize_content(resp.content.values_mut());
            }
        }
    }
}

impl Modify for SafeIntegerSchemasModifier {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        if let Some(components) = openapi.components.as_mut() {
            for schema in components.schemas.values_mut() {
                if let RefOr::T(inner) = schema {
                    Self::normalize_schema(inner);
                }
            }
        }
        for path_item in openapi.paths.paths.values_mut() {
            if let Some(params) = path_item.parameters.as_mut() {
                for param in params {
                    if let RefOr::T(p) = param
                        && let Some(RefOr::T(schema)) = p.schema.as_mut()
                    {
                        Self::normalize_schema(schema);
                    }
                }
            }
            for op in [
                path_item.get.as_mut(),
                path_item.put.as_mut(),
                path_item.post.as_mut(),
                path_item.delete.as_mut(),
                path_item.options.as_mut(),
                path_item.head.as_mut(),
                path_item.patch.as_mut(),
                path_item.trace.as_mut(),
            ]
            .into_iter()
            .flatten()
            {
                Self::normalize_operation(op);
            }
        }
    }
}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Maltor Daemon Contract API",
        version = "1.0.0",
        description = "Canonical OpenAPI 3.1 contract for Maltor daemon HTTP/RPC, WebSocket frames, and desktop bridge DTOs.",
        license(name = "AGPL-3.0-only")
    ),
    servers(
        (url = "http://127.0.0.1:4310", description = "Local maltord loopback daemon")
    ),
    modifiers(&StrictClosedSchemasModifier, &SafeIntegerSchemasModifier),
    paths(
        crate::rpc::system::system_health_spec,
        crate::rpc::system::system_info_spec,
        crate::rpc::system::system_echo_spec,
        crate::rpc::projects::projects_list_spec,
        crate::rpc::projects::projects_create_spec,
        crate::rpc::projects::projects_get_spec,
        crate::rpc::projects::projects_update_spec,
        crate::rpc::projects::projects_delete_spec,
        crate::rpc::threads::threads_list_spec,
        crate::rpc::threads::threads_create_spec,
        crate::rpc::threads::threads_get_spec,
        crate::rpc::threads::threads_send_message_spec,
        crate::rpc::threads::threads_interrupt_spec,
        crate::rpc::threads::threads_list_events_spec,
        crate::rpc::approvals::approvals_list_pending_spec,
        crate::rpc::approvals::approvals_resolve_spec,
    ),
    components(schemas(
        HostId,
        DaemonInstanceId,
        SessionId,
        RunId,
        EventId,
        IdempotencyKey,
        ProjectId,
        ThreadId,
        TurnId,
        ApprovalId,
        ErrorCode,
        DomainErrorEnvelope,
        DesktopPlatform,
        DesktopThemeSource,
        DesktopHexColor,
        DesktopShellCommand,
        DesktopNotificationPayload,
        DesktopNotificationClickPayload,
        LocalDaemonCredentials,
        DesktopWindowState,
        DesktopConfirmDialogType,
        DesktopConfirmDialogOptions,
        DesktopProgressBarMode,
        DesktopProgressBarState,
        DesktopLoginItemState,
        DesktopDocumentState,
        DesktopBeforeQuitStatus,
        DesktopOpenTarget,
        ThreadStatus,
        TurnRole,
        TurnStatus,
        ApprovalRisk,
        ApprovalDecision,
        ApprovalStatus,
        ApprovalRequest,
        ThreadEventType,
        TurnStartedEventPayload,
        TextDeltaEventPayload,
        ThinkingDeltaEventPayload,
        ToolCallEventPayload,
        ToolResultEventPayload,
        ApprovalRequestedEventPayload,
        ApprovalResolvedEventPayload,
        TurnCompletedEventPayload,
        TurnFailedEventPayload,
        ThreadEvent,
        HostConnectionState,
        WsChannel,
        WsClientFrame,
        HostStatusPayload,
        PtyOutputPayload,
        WsApprovalUpdatedPayload,
        ApprovalUpdatedEventType,
        WsThreadEventEnvelope,
        WsApprovalUpdatedEnvelope,
        WsServerEventEnvelope,
        WsServerControlFrame,
        SystemCapabilities,
        SystemHealthOutput,
        SystemInfoOutput,
        SystemEchoInput,
        SystemEchoOutput,
        Project,
        ProjectListOutput,
        ProjectCreateInput,
        ProjectUpdateInput,
        ProjectDeleteOutput,
        Thread,
        Turn,
        ThreadListQuery,
        ThreadListOutput,
        ThreadCreateInput,
        ThreadGetOutput,
        ThreadSendMessageInput,
        ThreadSendMessageOutput,
        ThreadInterruptOutput,
        ThreadListEventsQuery,
        ThreadListEventsOutput,
        ApprovalListPendingQuery,
        ApprovalListPendingOutput,
        ApprovalResolveInput,
    )),
    tags(
        (name = "system", description = "Daemon health, runtime metadata, and idempotency echo"),
        (name = "projects", description = "Workspace project registry"),
        (name = "threads", description = "Agent conversation threads, turns, and sequenced events"),
        (name = "approvals", description = "Permission gate approval queue")
    )
)]
pub struct MaltorApiDoc;

pub fn export_openapi_json() -> Result<String, ContractError> {
    let mut json = MaltorApiDoc::openapi().to_pretty_json()?;
    if !json.ends_with('\n') {
        json.push('\n');
    }
    Ok(json)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParityFixtureCase {
    pub schema: String,
    pub name: String,
    pub valid: bool,
    pub value: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParityFixtureBundle {
    pub schema_version: String,
    pub cases: Vec<ParityFixtureCase>,
}

fn valid_case<T: Serialize>(
    schema: &str,
    name: &str,
    value: &T,
) -> Result<ParityFixtureCase, ContractError> {
    Ok(ParityFixtureCase {
        schema: schema.to_owned(),
        name: name.to_owned(),
        valid: true,
        value: serde_json::to_value(value)?,
    })
}

fn invalid_case(schema: &str, name: &str, value: Value) -> ParityFixtureCase {
    ParityFixtureCase {
        schema: schema.to_owned(),
        name: name.to_owned(),
        valid: false,
        value,
    }
}

pub fn build_parity_fixtures() -> Result<ParityFixtureBundle, ContractError> {
    let host_id = HostId::new("host-local-1")?;
    let daemon_id = DaemonInstanceId::new("daemon-inst-1")?;
    let project_id = ProjectId::new("proj-1")?;
    let thread_id = ThreadId::new("thr-1")?;
    let turn_id = TurnId::new("turn-1")?;
    let run_id = RunId::new("run-1")?;
    let event_id = EventId::new("evt-1")?;
    let approval_id = ApprovalId::new("apr-1")?;
    let idempotency_key = IdempotencyKey::new("idem-key-1")?;

    let project = Project {
        id: project_id.clone(),
        name: "Maltor Core".to_owned(),
        directories: vec!["/workspace/maltor".to_owned()],
        created_at: "2026-12-26T00:00:00Z".to_owned(),
        updated_at: "2026-12-26T00:00:00Z".to_owned(),
    };

    let thread = Thread {
        id: thread_id.clone(),
        project_id: Some(project_id.clone()),
        title: "Wave 0 Contract".to_owned(),
        agent_driver: "acp-v1".to_owned(),
        model: Some("claude-sonnet-4".to_owned()),
        status: ThreadStatus::Idle,
        created_at: "2026-12-26T00:00:00Z".to_owned(),
        updated_at: "2026-12-26T00:00:00Z".to_owned(),
    };

    let send_message = ThreadSendMessageInput {
        idempotency_key: idempotency_key.clone(),
        content: "Run cargo test across the workspace.".to_owned(),
    };

    let approval = ApprovalRequest {
        id: approval_id,
        thread_id: thread_id.clone(),
        turn_id: turn_id.clone(),
        tool_name: "shell.exec".to_owned(),
        summary: "Execute cargo clippy".to_owned(),
        risk: ApprovalRisk::Medium,
        payload: json!({"cmd": "cargo clippy --workspace"}),
        status: ApprovalStatus::Pending,
        decision_reason: None,
        created_at: "2026-12-26T00:00:00Z".to_owned(),
        resolved_at: None,
    };

    let thread_event = ThreadEvent::TextDelta {
        id: event_id.clone(),
        seq: 1,
        thread_id: thread_id.clone(),
        turn_id: turn_id.clone(),
        run_id: Some(run_id.clone()),
        occurred_at: "2026-12-26T00:00:00Z".to_owned(),
        payload: TextDeltaEventPayload {
            delta: "Hello from Rust".to_owned(),
            message_id: Some("msg-1".to_owned()),
        },
    };

    let approval_event = ThreadEvent::ApprovalRequested {
        id: EventId::new("evt-2")?,
        seq: 2,
        thread_id: thread_id.clone(),
        turn_id,
        run_id: Some(run_id),
        occurred_at: "2026-12-26T00:00:01Z".to_owned(),
        payload: ApprovalRequestedEventPayload { approval },
    };

    let ws_subscribe = WsClientFrame::Subscribe {
        channel: WsChannel::HostStatus,
        last_seq: Some(42),
        daemon_instance_id: Some(daemon_id.clone()),
    };

    let ws_auth_ok = WsServerControlFrame::AuthOk {
        daemon_instance_id: daemon_id.clone(),
    };

    let ws_replay_too_old = WsServerControlFrame::ReplayTooOld {
        channel: WsChannel::HostStatus,
        oldest_available_seq: 100,
        latest_seq: 250,
    };

    let notification = DesktopNotificationPayload {
        title: "Approval Required".to_owned(),
        body: "Agent requested shell access.".to_owned(),
        route: Some("/threads/thr-1".to_owned()),
    };

    let system_info = SystemInfoOutput {
        daemon_instance_id: daemon_id,
        protocol_version: "1".to_owned(),
        version: "0.1.0".to_owned(),
        platform: "macos".to_owned(),
        arch: "aarch64".to_owned(),
        runtime_version: "rustc 1.93.0".to_owned(),
        capabilities: SystemCapabilities {
            acp_v1: true,
            mcp_streamable_http: true,
            pty: true,
            web_static: false,
        },
    };

    let mut error_details = BTreeMap::new();
    error_details.insert("field".to_owned(), json!("lastSeq"));
    let error_envelope = DomainErrorEnvelope {
        code: ErrorCode::InvalidInput,
        message: "Unknown field afterSeq".to_owned(),
        retryable: false,
        details: Some(error_details),
    };

    let cases = vec![
        // Valid cases generated directly from Rust contract types
        valid_case("HostId", "valid_host_id", &host_id)?,
        valid_case("ProjectId", "valid_project_id", &project_id)?,
        valid_case("ThreadId", "valid_thread_id", &thread_id)?,
        valid_case(
            "DomainErrorEnvelope",
            "valid_error_envelope",
            &error_envelope,
        )?,
        valid_case("SystemInfoOutput", "valid_system_info", &system_info)?,
        valid_case("Project", "valid_project", &project)?,
        valid_case("Thread", "valid_thread", &thread)?,
        valid_case(
            "ThreadSendMessageInput",
            "valid_send_message",
            &send_message,
        )?,
        valid_case(
            "ThreadListEventsQuery",
            "valid_list_events_query",
            &ThreadListEventsQuery {
                last_seq: Some(10),
                limit: Some(50),
            },
        )?,
        valid_case("ThreadEvent", "valid_text_delta_event", &thread_event)?,
        valid_case(
            "ThreadEvent",
            "valid_approval_requested_event",
            &approval_event,
        )?,
        valid_case("WsClientFrame", "valid_ws_subscribe", &ws_subscribe)?,
        valid_case("WsServerControlFrame", "valid_ws_auth_ok", &ws_auth_ok)?,
        valid_case(
            "WsServerControlFrame",
            "valid_ws_replay_too_old",
            &ws_replay_too_old,
        )?,
        valid_case(
            "DesktopNotificationPayload",
            "valid_desktop_notification",
            &notification,
        )?,
        valid_case(
            "DesktopPlatform",
            "valid_macos_platform",
            &DesktopPlatform::Macos,
        )?,
        valid_case(
            "DesktopHexColor",
            "valid_hex_color",
            &DesktopHexColor::new("#121215")?,
        )?,
        // Invalid cases covering all failure/boundary classes
        invalid_case("HostId", "empty_host_id", json!("")),
        invalid_case("HostId", "whitespace_host_id", json!("   ")),
        invalid_case("HostId", "oversized_host_id_129", json!("h".repeat(129))),
        invalid_case("ProjectId", "empty_project_id", json!("")),
        invalid_case("ProjectId", "whitespace_project_id", json!("   ")),
        invalid_case(
            "ProjectId",
            "oversized_project_id_129",
            json!("p".repeat(129)),
        ),
        invalid_case("ThreadId", "empty_thread_id", json!("")),
        invalid_case(
            "ThreadId",
            "oversized_thread_id_129",
            json!("t".repeat(129)),
        ),
        invalid_case(
            "ThreadSendMessageInput",
            "empty_message_content",
            json!({"idempotencyKey": "idem-1", "content": ""}),
        ),
        invalid_case(
            "ThreadSendMessageInput",
            "oversized_message_content_100001",
            json!({"idempotencyKey": "idem-1", "content": "x".repeat(100_001)}),
        ),
        invalid_case(
            "ThreadCreateInput",
            "whitespace_thread_title",
            json!({"title": "   "}),
        ),
        invalid_case(
            "ThreadCreateInput",
            "oversized_thread_title_201",
            json!({"title": "t".repeat(201)}),
        ),
        invalid_case("ThreadListEventsQuery", "zero_limit", json!({"limit": 0})),
        invalid_case(
            "ThreadListEventsQuery",
            "oversized_limit_1001",
            json!({"limit": 1001}),
        ),
        invalid_case(
            "ThreadListEventsQuery",
            "legacy_after_seq_query_rejected",
            json!({"afterSeq": 5}),
        ),
        invalid_case("ErrorCode", "unknown_error_code", json!("UNKNOWN_CODE")),
        invalid_case("ThreadStatus", "unknown_thread_status", json!("archived")),
        invalid_case(
            "ThreadEvent",
            "unknown_thread_event_type",
            json!({
                "type": "unknown.event",
                "id": "evt-99",
                "seq": 1,
                "threadId": "thr-1",
                "turnId": "turn-1",
                "runId": null,
                "occurredAt": "2026-12-26T00:00:00Z",
                "payload": {}
            }),
        ),
        invalid_case(
            "WsClientFrame",
            "legacy_after_seq_subscribe_rejected",
            json!({
                "type": "subscribe",
                "channel": "host.status",
                "afterSeq": 5
            }),
        ),
        invalid_case(
            "WsClientFrame",
            "oversized_unsafe_js_int",
            json!({
                "type": "subscribe",
                "channel": "host.status",
                "lastSeq": 9_007_199_254_740_992_u64
            }),
        ),
        invalid_case(
            "WsClientFrame",
            "unknown_ws_client_frame_type",
            json!({"type": "legacy_hello"}),
        ),
        invalid_case(
            "WsServerControlFrame",
            "unknown_ws_server_frame_type",
            json!({"type": "legacy_ack"}),
        ),
        invalid_case("DesktopPlatform", "legacy_darwin_platform", json!("darwin")),
        invalid_case("DesktopPlatform", "legacy_win32_platform", json!("win32")),
        invalid_case("DesktopHexColor", "short_hex_color", json!("#fff")),
        invalid_case("DesktopHexColor", "non_hex_color", json!("#zzzzzz")),
        invalid_case(
            "DesktopNotificationPayload",
            "whitespace_notification_title",
            json!({"title": "   ", "body": "ok"}),
        ),
    ];

    Ok(ParityFixtureBundle {
        schema_version: "1.0.0".to_owned(),
        cases,
    })
}

pub fn export_parity_fixtures_json() -> Result<String, ContractError> {
    let bundle = build_parity_fixtures()?;
    let mut json = serde_json::to_string_pretty(&bundle)?;
    if !json.ends_with('\n') {
        json.push('\n');
    }
    Ok(json)
}

pub fn export_contract_artifacts(out_dir: &Path) -> Result<(), ContractError> {
    fs::create_dir_all(out_dir)?;
    fs::write(out_dir.join("openapi.json"), export_openapi_json()?)?;
    fs::write(
        out_dir.join("parity-fixtures.json"),
        export_parity_fixtures_json()?,
    )?;
    Ok(())
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    fn rust_accepts(schema: &str, value: Value) -> bool {
        match schema {
            "HostId" => serde_json::from_value::<HostId>(value).is_ok(),
            "ProjectId" => serde_json::from_value::<ProjectId>(value).is_ok(),
            "ThreadId" => serde_json::from_value::<ThreadId>(value).is_ok(),
            "ErrorCode" => serde_json::from_value::<ErrorCode>(value).is_ok(),
            "DomainErrorEnvelope" => serde_json::from_value::<DomainErrorEnvelope>(value).is_ok(),
            "SystemInfoOutput" => serde_json::from_value::<SystemInfoOutput>(value).is_ok(),
            "Project" => serde_json::from_value::<Project>(value).is_ok(),
            "Thread" => serde_json::from_value::<Thread>(value).is_ok(),
            "ThreadStatus" => serde_json::from_value::<ThreadStatus>(value).is_ok(),
            "ThreadCreateInput" => serde_json::from_value::<ThreadCreateInput>(value).is_ok(),
            "ThreadSendMessageInput" => {
                serde_json::from_value::<ThreadSendMessageInput>(value).is_ok()
            }
            "ThreadListEventsQuery" => {
                serde_json::from_value::<ThreadListEventsQuery>(value).is_ok()
            }
            "ThreadEvent" => serde_json::from_value::<ThreadEvent>(value).is_ok(),
            "WsClientFrame" => serde_json::from_value::<WsClientFrame>(value).is_ok(),
            "WsServerControlFrame" => serde_json::from_value::<WsServerControlFrame>(value).is_ok(),
            "DesktopNotificationPayload" => {
                serde_json::from_value::<DesktopNotificationPayload>(value).is_ok()
            }
            "DesktopPlatform" => serde_json::from_value::<DesktopPlatform>(value).is_ok(),
            "DesktopHexColor" => serde_json::from_value::<DesktopHexColor>(value).is_ok(),
            other => panic!("unhandled parity fixture schema: {other}"),
        }
    }

    #[test]
    fn openapi_export_is_complete_safe_int_normalized_and_byte_deterministic() {
        let openapi_a = export_openapi_json().unwrap();
        let openapi_b = export_openapi_json().unwrap();
        assert_eq!(openapi_a, openapi_b, "OpenAPI export must be deterministic");

        let required_paths = [
            "/api/v1/system/health",
            "/api/v1/system/info",
            "/api/v1/system/echo",
            "/api/v1/projects",
            "/api/v1/projects/{project_id}",
            "/api/v1/threads",
            "/api/v1/threads/{thread_id}",
            "/api/v1/threads/{thread_id}/messages",
            "/api/v1/threads/{thread_id}/interrupt",
            "/api/v1/threads/{thread_id}/events",
            "/api/v1/approvals/pending",
            "/api/v1/approvals/{approval_id}/resolve",
        ];
        for path in required_paths {
            assert!(
                openapi_a.contains(path),
                "OpenAPI missing expected path {path}"
            );
        }
        assert!(!openapi_a.contains("afterSeq"));
        assert!(!openapi_a.contains("nodeVersion"));
        assert!(
            !openapi_a.contains("\"int64\"") && !openapi_a.contains("\"uint64\""),
            "OpenAPI must normalize 64-bit integers to JSON safe integers without int64/uint64 format"
        );
        assert!(openapi_a.contains("9007199254740991"));
        assert!(openapi_a.contains("WsClientFrame"));
        assert!(openapi_a.contains("WsServerControlFrame"));
        assert!(openapi_a.contains("ThreadEvent"));
        assert!(openapi_a.contains("DesktopPlatform"));
        assert!(!openapi_a.contains("darwin"));
        assert!(!openapi_a.contains("win32"));

        let parsed: Value = serde_json::from_str(&openapi_a).unwrap();
        assert_eq!(parsed["servers"][0]["url"], json!("http://127.0.0.1:4310"));
        let max_safe = json!(MAX_SAFE_INTEGER);
        assert_eq!(
            parsed["components"]["schemas"]["HostStatusPayload"]["properties"]["uptimeMs"]["maximum"],
            max_safe
        );
        assert_eq!(
            parsed["components"]["schemas"]["ThreadListEventsOutput"]["properties"]["latestSeq"]["maximum"],
            max_safe
        );
        assert_eq!(
            parsed["components"]["schemas"]["ThreadListEventsQuery"]["properties"]["lastSeq"]["maximum"],
            max_safe
        );
        assert_eq!(
            parsed["components"]["schemas"]["WsThreadEventEnvelope"]["properties"]["seq"]["maximum"],
            max_safe
        );
        assert_eq!(
            parsed["components"]["schemas"]["WsApprovalUpdatedEnvelope"]["properties"]["seq"]["maximum"],
            max_safe
        );
        assert_eq!(
            parsed["components"]["schemas"]["WsServerEventEnvelope"]["properties"]["seq"]["maximum"],
            max_safe
        );
        for param in parsed["paths"]["/api/v1/threads/{thread_id}/events"]["get"]["parameters"]
            .as_array()
            .unwrap()
        {
            if param["name"] == "lastSeq" {
                assert_eq!(param["schema"]["minimum"], json!(0));
                assert_eq!(param["schema"]["maximum"], max_safe);
                assert!(param["schema"].get("format").is_none());
            }
            if param["name"] == "limit" {
                assert_eq!(param["schema"]["minimum"], json!(1));
                assert_eq!(param["schema"]["maximum"], json!(1000));
            }
        }
    }

    #[test]
    fn export_contract_artifacts_writes_only_openapi_and_parity_fixtures() {
        let out_dir =
            std::env::temp_dir().join(format!("maltor-contract-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&out_dir);
        export_contract_artifacts(&out_dir).unwrap();

        let mut names: Vec<String> = fs::read_dir(&out_dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        let _ = fs::remove_dir_all(&out_dir);

        assert_eq!(names, vec!["openapi.json", "parity-fixtures.json"]);
    }

    #[test]
    fn parity_fixtures_are_deterministic_and_match_rust_deserializers() {
        let fixtures_a = export_parity_fixtures_json().unwrap();
        let fixtures_b = export_parity_fixtures_json().unwrap();
        assert_eq!(fixtures_a, fixtures_b);

        let bundle = build_parity_fixtures().unwrap();
        assert!(!bundle.cases.is_empty());
        for case in bundle.cases {
            let actual = rust_accepts(&case.schema, case.value);
            assert_eq!(
                actual, case.valid,
                "parity fixture `{}` ({}) disagreed with Rust deserializer",
                case.name, case.schema
            );
        }
    }
}
