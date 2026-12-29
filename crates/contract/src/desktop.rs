use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::ids::DaemonInstanceId;

/// Loopback attach/handshake credentials exchanged between a local `maltord` daemon
/// and a desktop/CLI host attaching to it. Electron UI shell bridge types live solely
/// in `packages/contract/src/desktop-bridge.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LocalDaemonCredentials {
    #[serde(deserialize_with = "crate::validation::de_http_url")]
    #[schema(format = "uri", min_length = 1)]
    pub base_url: String,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 4096>")]
    #[schema(min_length = 1, max_length = 4096)]
    pub token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub daemon_instance_id: Option<DaemonInstanceId>,
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn local_daemon_credentials_roundtrip_and_reject_invalid_url_or_empty_token() {
        let valid =
            r#"{"baseUrl":"http://127.0.0.1:4310","token":"tok-1","daemonInstanceId":"d-1"}"#;
        let parsed: LocalDaemonCredentials = serde_json::from_str(valid).unwrap();
        assert_eq!(parsed.base_url, "http://127.0.0.1:4310");
        assert_eq!(parsed.token, "tok-1");
        assert_eq!(
            parsed
                .daemon_instance_id
                .as_ref()
                .map(DaemonInstanceId::as_str),
            Some("d-1")
        );

        for invalid in [
            r#"{"baseUrl":"ftp://127.0.0.1:4310","token":"tok-1"}"#,
            r#"{"baseUrl":"http://127.0.0.1:4310","token":""}"#,
        ] {
            assert!(serde_json::from_str::<LocalDaemonCredentials>(invalid).is_err());
        }
    }
}
