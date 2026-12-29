use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::errors::DomainErrorEnvelope;
use crate::events::thread::{ApprovalRequest, ThreadEvent, ThreadEventType};
use crate::ids::{DaemonInstanceId, EventId};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "kebab-case")]
pub enum HostConnectionState {
    Connecting,
    Connected,
    Degraded,
    Reconnecting,
    Offline,
    AuthExpired,
    HostUnavailable,
    ReplayTooOld,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub enum WsChannel {
    #[serde(rename = "host.status")]
    HostStatus,
    #[serde(rename = "pty.output")]
    PtyOutput,
}

/// WebSocket frame sent from client to daemon; subscribe replay cursors use `lastSeq` only.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum WsClientFrame {
    Auth {
        #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 4096>")]
        #[schema(min_length = 1, max_length = 4096)]
        token: String,
    },
    Subscribe {
        channel: WsChannel,
        #[serde(
            rename = "lastSeq",
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "crate::validation::de_opt_safe_u64"
        )]
        #[schema(minimum = 0)]
        last_seq: Option<u64>,
        #[serde(
            rename = "daemonInstanceId",
            default,
            skip_serializing_if = "Option::is_none"
        )]
        daemon_instance_id: Option<DaemonInstanceId>,
    },
    Unsubscribe {
        channel: WsChannel,
    },
    Ping {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schema(format = "date-time")]
        timestamp: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct HostStatusPayload {
    pub active_runs: u32,
    pub pending_approvals: u32,
    #[serde(deserialize_with = "crate::validation::de_safe_u64")]
    #[schema(minimum = 0)]
    pub uptime_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PtyOutputPayload {
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 256>")]
    #[schema(min_length = 1, max_length = 256)]
    pub pty_id: String,
    pub chunk: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WsApprovalUpdatedPayload {
    pub approval: ApprovalRequest,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub enum ApprovalUpdatedEventType {
    #[serde(rename = "approval.updated")]
    ApprovalUpdated,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WsThreadEventEnvelope {
    pub daemon_instance_id: DaemonInstanceId,
    pub stream: WsChannel,
    #[serde(deserialize_with = "crate::validation::de_safe_u64")]
    #[schema(minimum = 0)]
    pub seq: u64,
    pub event_id: EventId,
    #[schema(format = "date-time")]
    pub occurred_at: String,
    #[serde(rename = "type")]
    pub event_type: ThreadEventType,
    pub payload: ThreadEvent,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WsApprovalUpdatedEnvelope {
    pub daemon_instance_id: DaemonInstanceId,
    pub stream: WsChannel,
    #[serde(deserialize_with = "crate::validation::de_safe_u64")]
    #[schema(minimum = 0)]
    pub seq: u64,
    pub event_id: EventId,
    #[schema(format = "date-time")]
    pub occurred_at: String,
    #[serde(rename = "type")]
    pub event_type: ApprovalUpdatedEventType,
    pub payload: WsApprovalUpdatedPayload,
}

/// Per-channel WebSocket event envelope.
///
/// NOTE: `seq` is the per-channel in-memory WebSocket ring cursor used exclusively for
/// `/ws` reconnect replay (`WsClientFrame::Subscribe.last_seq`). It is distinct from
/// SQLite's global `ThreadEvent.seq` used by `GET /api/v1/threads/{thread_id}/events`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WsServerEventEnvelope {
    pub daemon_instance_id: DaemonInstanceId,
    pub stream: WsChannel,
    #[serde(deserialize_with = "crate::validation::de_safe_u64")]
    #[schema(minimum = 0)]
    pub seq: u64,
    pub event_id: EventId,
    #[schema(format = "date-time")]
    pub occurred_at: String,
    #[serde(
        rename = "type",
        deserialize_with = "crate::validation::de_raw_string::<_, 1, 128>"
    )]
    #[schema(min_length = 1, max_length = 128)]
    pub event_type: String,
    pub payload: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum WsServerControlFrame {
    AuthOk {
        #[serde(rename = "daemonInstanceId")]
        daemon_instance_id: DaemonInstanceId,
    },
    AuthError {
        error: DomainErrorEnvelope,
    },
    ReplayComplete {
        channel: WsChannel,
        #[serde(
            rename = "latestSeq",
            deserialize_with = "crate::validation::de_safe_u64"
        )]
        #[schema(minimum = 0)]
        latest_seq: u64,
    },
    ReplayTooOld {
        channel: WsChannel,
        #[serde(
            rename = "oldestAvailableSeq",
            deserialize_with = "crate::validation::de_safe_u64"
        )]
        #[schema(minimum = 0)]
        oldest_available_seq: u64,
        #[serde(
            rename = "latestSeq",
            deserialize_with = "crate::validation::de_safe_u64"
        )]
        #[schema(minimum = 0)]
        latest_seq: u64,
    },
    InstanceMismatch {
        #[serde(rename = "expectedDaemonInstanceId")]
        expected_daemon_instance_id: DaemonInstanceId,
        #[serde(rename = "actualDaemonInstanceId")]
        actual_daemon_instance_id: DaemonInstanceId,
    },
    Pong {
        #[schema(format = "date-time")]
        timestamp: String,
    },
    Event {
        event: WsServerEventEnvelope,
    },
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::errors::ErrorCode;

    #[test]
    fn ws_client_frame_roundtrips_and_rejects_legacy_after_seq_and_unknown_variants() {
        let valid_frames = [
            WsClientFrame::Auth {
                token: "secret-token".to_owned(),
            },
            WsClientFrame::Subscribe {
                channel: WsChannel::HostStatus,
                last_seq: Some(42),
                daemon_instance_id: Some(DaemonInstanceId::new("daemon-1").unwrap()),
            },
            WsClientFrame::Unsubscribe {
                channel: WsChannel::PtyOutput,
            },
            WsClientFrame::Ping {
                timestamp: Some("2026-12-26T00:00:00Z".to_owned()),
            },
        ];

        for frame in valid_frames {
            let encoded = serde_json::to_string(&frame).unwrap();
            let decoded: WsClientFrame = serde_json::from_str(&encoded).unwrap();
            assert_eq!(decoded, frame);
        }

        let invalid_frames = [
            r#"{"type":"subscribe","channel":"host.status","afterSeq":5}"#,
            r#"{"type":"subscribe","channel":"host.status","lastSeq":5,"afterSeq":5}"#,
            r#"{"type":"subscribe","channel":"unknown.channel"}"#,
            r#"{"type":"auth","token":""}"#,
            r#"{"type":"subscribe","channel":"host.status","lastSeq":9007199254740992}"#,
            r#"{"type":"unknown_frame"}"#,
        ];

        for raw in invalid_frames {
            assert!(
                serde_json::from_str::<WsClientFrame>(raw).is_err(),
                "expected WsClientFrame fail-closed rejection for {raw}"
            );
        }
    }

    #[test]
    fn all_seven_ws_server_control_frames_roundtrip_and_reject_unknown_tags() {
        let daemon_id = DaemonInstanceId::new("daemon-1").unwrap();
        let other_daemon_id = DaemonInstanceId::new("daemon-2").unwrap();
        let frames = [
            WsServerControlFrame::AuthOk {
                daemon_instance_id: daemon_id.clone(),
            },
            WsServerControlFrame::AuthError {
                error: DomainErrorEnvelope {
                    code: ErrorCode::Unauthorized,
                    message: "Invalid bearer token".to_owned(),
                    retryable: false,
                    details: None,
                },
            },
            WsServerControlFrame::ReplayComplete {
                channel: WsChannel::HostStatus,
                latest_seq: 12,
            },
            WsServerControlFrame::ReplayTooOld {
                channel: WsChannel::HostStatus,
                oldest_available_seq: 50,
                latest_seq: 99,
            },
            WsServerControlFrame::InstanceMismatch {
                expected_daemon_instance_id: daemon_id.clone(),
                actual_daemon_instance_id: other_daemon_id,
            },
            WsServerControlFrame::Pong {
                timestamp: "2026-12-26T00:00:00Z".to_owned(),
            },
            WsServerControlFrame::Event {
                event: WsServerEventEnvelope {
                    daemon_instance_id: daemon_id,
                    stream: WsChannel::HostStatus,
                    seq: 13,
                    event_id: EventId::new("evt-13").unwrap(),
                    occurred_at: "2026-12-26T00:00:00Z".to_owned(),
                    event_type: "host.status".to_owned(),
                    payload: json!({"activeRuns": 1, "pendingApprovals": 0, "uptimeMs": 5000}),
                },
            },
        ];

        assert_eq!(frames.len(), 7);
        for (idx, frame) in frames.into_iter().enumerate() {
            let encoded = serde_json::to_string(&frame).unwrap();
            let decoded: WsServerControlFrame = serde_json::from_str(&encoded).unwrap();
            assert_eq!(decoded, frame, "mismatch on frame #{idx}");
        }

        let invalid_server_frames = [
            r#"{"type":"unknown"}"#,
            r#"{"type":"pong","timestamp":"2026-12-26T00:00:00Z","unexpected":1}"#,
            r#"{"type":"replay_complete","channel":"host.status","latestSeq":9007199254740992}"#,
            r#"{"type":"replay_too_old","channel":"host.status","oldestAvailableSeq":9007199254740992,"latestSeq":1}"#,
            r#"{"type":"replay_too_old","channel":"host.status","oldestAvailableSeq":1,"latestSeq":9007199254740992}"#,
        ];
        for raw in invalid_server_frames {
            assert!(serde_json::from_str::<WsServerControlFrame>(raw).is_err());
        }
        assert!(
            serde_json::from_str::<HostStatusPayload>(
                r#"{"activeRuns":0,"pendingApprovals":0,"uptimeMs":9007199254740992}"#
            )
            .is_err()
        );
    }
}
