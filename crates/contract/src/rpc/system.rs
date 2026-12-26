use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::errors::DomainErrorEnvelope;
use crate::ids::{DaemonInstanceId, IdempotencyKey};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SystemCapabilities {
    pub acp_v1: bool,
    pub mcp_streamable_http: bool,
    pub pty: bool,
    pub web_static: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SystemHealthOutput {
    pub ok: bool,
    #[schema(format = "date-time")]
    pub timestamp: String,
}

/// Runtime-neutral daemon metadata and capabilities.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfoOutput {
    pub daemon_instance_id: DaemonInstanceId,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 64>")]
    #[schema(min_length = 1, max_length = 64)]
    pub protocol_version: String,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 64>")]
    #[schema(min_length = 1, max_length = 64)]
    pub version: String,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 64>")]
    #[schema(min_length = 1, max_length = 64)]
    pub platform: String,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 64>")]
    #[schema(min_length = 1, max_length = 64)]
    pub arch: String,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 128>")]
    #[schema(min_length = 1, max_length = 128)]
    pub runtime_version: String,
    pub capabilities: SystemCapabilities,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SystemEchoInput {
    pub idempotency_key: IdempotencyKey,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 4096>")]
    #[schema(min_length = 1, max_length = 4096)]
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SystemEchoOutput {
    pub idempotency_key: IdempotencyKey,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 4096>")]
    #[schema(min_length = 1, max_length = 4096)]
    pub message: String,
    #[schema(format = "date-time")]
    pub echoed_at: String,
    pub daemon_instance_id: DaemonInstanceId,
}

#[utoipa::path(
    get,
    path = "/api/v1/system/health",
    operation_id = "system_health",
    tag = "system",
    responses(
        (status = 200, description = "Daemon liveness probe", body = SystemHealthOutput),
        (status = 500, description = "Internal daemon error", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn system_health_spec() {}

#[utoipa::path(
    get,
    path = "/api/v1/system/info",
    operation_id = "system_info",
    tag = "system",
    responses(
        (status = 200, description = "Daemon runtime metadata and capabilities", body = SystemInfoOutput),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn system_info_spec() {}

#[utoipa::path(
    post,
    path = "/api/v1/system/echo",
    operation_id = "system_echo",
    tag = "system",
    request_body = SystemEchoInput,
    responses(
        (status = 200, description = "Idempotent echo response", body = SystemEchoOutput),
        (status = 400, description = "Invalid input", body = DomainErrorEnvelope),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope),
        (status = 409, description = "Idempotency conflict", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn system_echo_spec() {}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn system_info_uses_runtime_version_and_echo_enforces_message_bounds() {
        let info = SystemInfoOutput {
            daemon_instance_id: DaemonInstanceId::new("daemon-1").unwrap(),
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
        let encoded = serde_json::to_string(&info).unwrap();
        assert!(encoded.contains("\"runtimeVersion\":\"rustc 1.93.0\""));
        assert!(!encoded.contains("nodeVersion"));

        let oversized_echo = format!(
            r#"{{"idempotencyKey":"idem-1","message":"{}"}}"#,
            "m".repeat(4097)
        );
        assert!(serde_json::from_str::<SystemEchoInput>(&oversized_echo).is_err());
        assert!(
            serde_json::from_str::<SystemEchoInput>(r#"{"idempotencyKey":"idem-1","message":""}"#)
                .is_err()
        );
    }
}
