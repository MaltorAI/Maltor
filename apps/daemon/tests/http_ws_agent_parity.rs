#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{BTreeMap, HashSet};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use futures::{SinkExt, StreamExt};
use maltor_contract::errors::{DomainErrorEnvelope, ErrorCode};
use maltor_contract::events::thread::{
    ApprovalRequest, ApprovalStatus, ThreadEvent, ThreadEventType, ThreadStatus, TurnRole,
};
use maltor_contract::events::ws::{
    PtyOutputPayload, WsChannel, WsClientFrame, WsServerControlFrame, WsServerEventEnvelope,
};
use maltor_contract::ids::DaemonInstanceId;
use maltor_contract::rpc::approvals::ApprovalListPendingOutput;
use maltor_contract::rpc::projects::{Project, ProjectDeleteOutput, ProjectListOutput};
use maltor_contract::rpc::system::{
    SystemCapabilities, SystemEchoOutput, SystemHealthOutput, SystemInfoOutput,
};
use maltor_contract::rpc::threads::{
    Thread, ThreadGetOutput, ThreadInterruptOutput, ThreadListEventsOutput, ThreadListOutput,
    ThreadSendMessageOutput,
};
use maltor_daemon_core::domains::{
    DomainServices, DomainServicesConfig, StaticCommandLaunchResolver,
};
use maltor_daemon_core::pty::{PtyCreateOptions, PtyPool, PtyPoolOptions};
use maltor_daemon_core::runtime::{DaemonEnvMode, OriginHostPolicy, TokenStore};
use maltor_daemon_core::spawner::RegistryAgentSpawner;
use maltor_daemon_core::storage::{StorageClient, StorageOpenOptions};
use maltor_process::ProcessRegistry;
use maltord::ws::{WsHub, build_ws_router_with_hub};
use maltord::{MaltordState, build_maltord_router, http};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;
use tokio_tungstenite::tungstenite::Message as TungsteniteMessage;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;

const TEST_TOKEN: &str = "maltord-test-bearer-token-0123456789abcdef";

fn fake_acp_agent_path() -> PathBuf {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/agents/test/conformance/fake-acp-agent.mjs");
    assert!(
        path.exists(),
        "fake-acp-agent.mjs fixture missing at {}",
        path.display()
    );
    path
}

fn node_command() -> String {
    std::env::var("NODE_BINARY").unwrap_or_else(|_| "node".to_owned())
}

struct TestServer {
    addr: SocketAddr,
    host_header: String,
    token: String,
    state: MaltordState,
    workspace_dir: PathBuf,
    shutdown_tx: Option<oneshot::Sender<()>>,
    server_task: Option<tokio::task::JoinHandle<()>>,
    _temp_dir: tempfile::TempDir,
}

impl TestServer {
    async fn start() -> Self {
        Self::start_with_options(
            DaemonEnvMode::Development,
            Duration::from_secs(5),
            512,
            Duration::from_millis(32),
            vec!["https://custom.local:8443".to_owned()],
        )
        .await
    }

    async fn start_with_options(
        mode: DaemonEnvMode,
        ws_auth_timeout: Duration,
        ws_ring_capacity: usize,
        pty_coalesce_window: Duration,
        extra_allowed_origins: Vec<String>,
    ) -> Self {
        let temp_dir = tempfile::tempdir().expect("create temp dir");
        let db_path = temp_dir.path().join("data").join("maltor.sqlite");
        let workspace_dir = temp_dir.path().join("workspace");
        std::fs::create_dir_all(&workspace_dir).expect("create workspace dir");

        let (storage, _) = StorageClient::open(StorageOpenOptions::file(&db_path))
            .await
            .expect("open real SQLite WAL storage");

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind ephemeral loopback TCP listener");
        let addr = listener.local_addr().expect("local_addr");
        let host_header = format!("127.0.0.1:{}", addr.port());

        let daemon_instance_id = DaemonInstanceId::new("daemon-parity-1").unwrap();
        let registry = ProcessRegistry::new();
        let spawner = Arc::new(RegistryAgentSpawner::new(registry.clone()));
        let resolver = Arc::new(StaticCommandLaunchResolver::new(
            node_command(),
            vec![fake_acp_agent_path().to_string_lossy().into_owned()],
        ));

        let domains = DomainServices::new(DomainServicesConfig::new(
            daemon_instance_id.clone(),
            storage,
            spawner,
            resolver,
        ));
        let pty_pool = PtyPool::new(PtyPoolOptions::default());
        let token_store = Arc::new(TokenStore::new(Some(TEST_TOKEN.to_owned())).unwrap());
        let origin_host_policy = Arc::new(
            OriginHostPolicy::for_bind("127.0.0.1", addr.port(), mode, extra_allowed_origins)
                .unwrap(),
        );
        let capabilities = SystemCapabilities {
            acp_v1: true,
            mcp_streamable_http: true,
            pty: true,
            web_static: false,
        };

        let mut state = MaltordState::new(
            daemon_instance_id,
            domains,
            pty_pool,
            registry,
            token_store,
            origin_host_policy,
            capabilities,
        );
        state.ws_auth_timeout = ws_auth_timeout;
        state.ws_ring_capacity = ws_ring_capacity;
        state.pty_coalesce_window = pty_coalesce_window;

        let router = build_maltord_router(state.clone()).expect("build maltord router");
        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
        let server_task = tokio::spawn(async move {
            let _ = axum::serve(listener, router)
                .with_graceful_shutdown(async move {
                    let _ = shutdown_rx.await;
                })
                .await;
        });

        Self {
            addr,
            host_header,
            token: TEST_TOKEN.to_owned(),
            state,
            workspace_dir,
            shutdown_tx: Some(shutdown_tx),
            server_task: Some(server_task),
            _temp_dir: temp_dir,
        }
    }

    async fn shutdown(mut self) {
        self.state.set_ready(false);
        self.state.domains.shutdown(Duration::from_secs(2)).await;
        self.state.pty_pool.destroy_all().await;
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        if let Some(task) = self.server_task.take() {
            let _ = tokio::time::timeout(Duration::from_secs(3), task).await;
        }
    }
}

struct RawHttpResponse {
    status: u16,
    headers: BTreeMap<String, String>,
    body: Vec<u8>,
}

impl RawHttpResponse {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .get(&name.to_ascii_lowercase())
            .map(String::as_str)
    }

    fn json<T: serde::de::DeserializeOwned>(&self) -> T {
        serde_json::from_slice(&self.body).unwrap_or_else(|err| {
            panic!(
                "failed to decode JSON body (status={}): {err}; raw={:?}",
                self.status,
                String::from_utf8_lossy(&self.body)
            )
        })
    }
}

fn decode_chunked(mut raw: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    while !raw.is_empty() {
        let Some(pos) = raw.windows(2).position(|w| w == b"\r\n") else {
            break;
        };
        let size_str = std::str::from_utf8(&raw[..pos]).unwrap().trim();
        let size_hex = size_str.split(';').next().unwrap_or(size_str);
        let size = usize::from_str_radix(size_hex, 16).unwrap_or(0);
        raw = &raw[pos + 2..];
        if size == 0 {
            break;
        }
        let end = size.min(raw.len());
        out.extend_from_slice(&raw[..end]);
        raw = &raw[(end + 2).min(raw.len())..];
    }
    out
}

async fn send_raw_http(
    addr: SocketAddr,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: Option<&[u8]>,
) -> RawHttpResponse {
    let mut stream = TcpStream::connect(addr).await.expect("connect TCP");
    let mut req = format!("{method} {path} HTTP/1.1\r\nConnection: close\r\n");
    for (k, v) in headers {
        req.push_str(&format!("{k}: {v}\r\n"));
    }
    if let Some(payload) = body {
        req.push_str(&format!("Content-Length: {}\r\n", payload.len()));
    }
    req.push_str("\r\n");

    stream
        .write_all(req.as_bytes())
        .await
        .expect("write headers");
    if let Some(payload) = body {
        stream.write_all(payload).await.expect("write body");
    }
    stream.flush().await.expect("flush request");

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).await.expect("read response");

    let split = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .expect("HTTP response header delimiter");
    let head = std::str::from_utf8(&raw[..split]).expect("UTF-8 status & headers");
    let mut lines = head.split("\r\n");
    let status_line = lines.next().expect("HTTP status line");
    let status: u16 = status_line
        .split_whitespace()
        .nth(1)
        .expect("HTTP status code")
        .parse()
        .expect("numeric status code");

    let mut resp_headers = BTreeMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim().to_owned();
            resp_headers
                .entry(key)
                .and_modify(|existing: &mut String| {
                    existing.push_str(", ");
                    existing.push_str(&val);
                })
                .or_insert(val);
        }
    }

    let raw_body = &raw[split + 4..];
    let body = if resp_headers
        .get("transfer-encoding")
        .is_some_and(|v| v.to_ascii_lowercase().contains("chunked"))
    {
        decode_chunked(raw_body)
    } else {
        raw_body.to_vec()
    };

    RawHttpResponse {
        status,
        headers: resp_headers,
        body,
    }
}

#[tokio::test]
async fn http_security_cors_health_auth_echo_and_malformed_inputs_enforced_fail_closed() {
    let server = TestServer::start().await;
    let host = server.host_header.as_str();
    let auth_header = format!("Bearer {}", server.token);
    let vite_origin = "http://localhost:5173";

    // 1. Host & Origin fail-closed table (403 FORBIDDEN_ORIGIN + x-request-id, no CORS allow-origin).
    let hostile_cases: &[(&str, Vec<(&str, &str)>)] = &[
        ("missing_host", vec![]),
        ("wrong_host", vec![("Host", "evil.example:14310")]),
        (
            "disallowed_origin",
            vec![("Host", host), ("Origin", "https://evil.example")],
        ),
        (
            "opaque_null_origin",
            vec![("Host", host), ("Origin", "null")],
        ),
    ];
    for (label, hdrs) in hostile_cases {
        let res = send_raw_http(server.addr, "GET", "/healthz", hdrs, None).await;
        assert_eq!(res.status, 403, "case={label}");
        assert!(res.header("x-request-id").is_some(), "case={label}");
        assert!(
            res.header("access-control-allow-origin").is_none(),
            "case={label}"
        );
        let err: DomainErrorEnvelope = res.json();
        assert_eq!(err.code, ErrorCode::ForbiddenOrigin, "case={label}");
    }

    // 2. Allowed Origin OPTIONS preflight -> 204 without Bearer auth + exact CORS headers + x-request-id.
    let preflight = send_raw_http(
        server.addr,
        "OPTIONS",
        "/api/v1/system/info",
        &[
            ("Host", host),
            ("Origin", vite_origin),
            ("Access-Control-Request-Method", "POST"),
            ("X-Request-Id", "req-preflight-1"),
        ],
        None,
    )
    .await;
    assert_eq!(preflight.status, 204);
    assert!(preflight.body.is_empty());
    assert_eq!(preflight.header("x-request-id"), Some("req-preflight-1"));
    assert_eq!(
        preflight.header("access-control-allow-origin"),
        Some(vite_origin)
    );
    assert_eq!(preflight.header("vary"), Some("Origin"));
    assert_eq!(
        preflight.header("access-control-allow-methods"),
        Some("GET, POST, PATCH, DELETE, OPTIONS")
    );
    assert_eq!(
        preflight.header("access-control-allow-headers"),
        Some("authorization, content-type, x-request-id, mcp-session-id, last-event-id")
    );
    assert_eq!(preflight.header("access-control-max-age"), Some("600"));

    // 3. Unauthenticated probes: /healthz, /api/v1/system/health, and /readyz toggle (200 -> 503).
    let healthz = send_raw_http(
        server.addr,
        "GET",
        "/healthz",
        &[("Host", host), ("Origin", vite_origin)],
        None,
    )
    .await;
    assert_eq!(healthz.status, 200);
    assert_eq!(
        healthz.header("access-control-allow-origin"),
        Some(vite_origin)
    );
    assert!(healthz.header("x-request-id").is_some());
    assert!(healthz.json::<SystemHealthOutput>().ok);

    let api_health = send_raw_http(
        server.addr,
        "GET",
        "/api/v1/system/health",
        &[("Host", host)],
        None,
    )
    .await;
    assert_eq!(api_health.status, 200);
    assert!(api_health.json::<SystemHealthOutput>().ok);

    let ready_ok = send_raw_http(server.addr, "GET", "/readyz", &[("Host", host)], None).await;
    assert_eq!(ready_ok.status, 200);
    assert!(ready_ok.json::<SystemHealthOutput>().ok);

    server.state.set_ready(false);
    let ready_down = send_raw_http(server.addr, "GET", "/readyz", &[("Host", host)], None).await;
    assert_eq!(ready_down.status, 503);
    let down_env: DomainErrorEnvelope = ready_down.json();
    assert_eq!(down_env.code, ErrorCode::DaemonUnavailable);
    assert!(down_env.retryable);
    server.state.set_ready(true);

    // 4. Bearer auth enforcement & rejection of query `?token=...`.
    struct AuthFailCase<'a> {
        label: &'a str,
        path: &'a str,
        headers: &'a [(&'a str, &'a str)],
    }
    let missing_hdrs = [("Host", host)];
    let wrong_hdrs = [("Host", host), ("Authorization", "Bearer wrong-token")];
    let auth_fail_cases = [
        AuthFailCase {
            label: "missing_bearer",
            path: "/api/v1/system/info",
            headers: &missing_hdrs,
        },
        AuthFailCase {
            label: "wrong_bearer",
            path: "/api/v1/system/info",
            headers: &wrong_hdrs,
        },
        AuthFailCase {
            label: "query_token_rejected",
            path: "/api/v1/system/info?token=maltord-test-bearer-token-0123456789abcdef",
            headers: &missing_hdrs,
        },
    ];
    for case in auth_fail_cases {
        let res = send_raw_http(server.addr, "GET", case.path, case.headers, None).await;
        assert_eq!(res.status, 401, "case={}", case.label);
        let env: DomainErrorEnvelope = res.json();
        assert_eq!(env.code, ErrorCode::Unauthorized, "case={}", case.label);
    }

    // 5. Valid Bearer on /api/v1/system/info & /api/v1/system/echo idempotency + 409 conflict.
    let info_res = send_raw_http(
        server.addr,
        "GET",
        "/api/v1/system/info",
        &[("Host", host), ("Authorization", &auth_header)],
        None,
    )
    .await;
    assert_eq!(info_res.status, 200);
    let info: SystemInfoOutput = info_res.json();
    assert_eq!(info.daemon_instance_id.as_str(), "daemon-parity-1");

    let echo_payload = serde_json::to_vec(&json!({
        "idempotencyKey": "echo-idem-1",
        "message": "hello maltord"
    }))
    .unwrap();
    let echo_1 = send_raw_http(
        server.addr,
        "POST",
        "/api/v1/system/echo",
        &[
            ("Host", host),
            ("Authorization", &auth_header),
            ("Content-Type", "application/json"),
        ],
        Some(&echo_payload),
    )
    .await;
    assert_eq!(echo_1.status, 200);
    let echo_out_1: SystemEchoOutput = echo_1.json();

    let echo_2 = send_raw_http(
        server.addr,
        "POST",
        "/api/v1/system/echo",
        &[
            ("Host", host),
            ("Authorization", &auth_header),
            ("Content-Type", "application/json"),
        ],
        Some(&echo_payload),
    )
    .await;
    assert_eq!(echo_2.status, 200);
    assert_eq!(echo_2.json::<SystemEchoOutput>(), echo_out_1);

    let echo_conflict_payload = serde_json::to_vec(&json!({
        "idempotencyKey": "echo-idem-1",
        "message": "mutated payload"
    }))
    .unwrap();
    let echo_conflict = send_raw_http(
        server.addr,
        "POST",
        "/api/v1/system/echo",
        &[
            ("Host", host),
            ("Authorization", &auth_header),
            ("Content-Type", "application/json"),
        ],
        Some(&echo_conflict_payload),
    )
    .await;
    assert_eq!(echo_conflict.status, 409);
    assert_eq!(
        echo_conflict.json::<DomainErrorEnvelope>().code,
        ErrorCode::IdempotencyConflict
    );

    // 6. Malformed JSON, legacy ?afterSeq=0, invalid IDs, and unknown /api/* return JSON envelopes.
    let bad_json = send_raw_http(
        server.addr,
        "POST",
        "/api/v1/projects",
        &[
            ("Host", host),
            ("Authorization", &auth_header),
            ("Content-Type", "application/json"),
        ],
        Some(b"{not-valid-json"),
    )
    .await;
    assert_eq!(bad_json.status, 400);
    assert_eq!(
        bad_json.json::<DomainErrorEnvelope>().code,
        ErrorCode::InvalidInput
    );

    let bad_project_name = send_raw_http(
        server.addr,
        "POST",
        "/api/v1/projects",
        &[
            ("Host", host),
            ("Authorization", &auth_header),
            ("Content-Type", "application/json"),
        ],
        Some(br#"{"name":"   "}"#),
    )
    .await;
    assert_eq!(bad_project_name.status, 400);
    assert_eq!(
        bad_project_name.json::<DomainErrorEnvelope>().code,
        ErrorCode::InvalidInput
    );

    let legacy_after_seq = send_raw_http(
        server.addr,
        "GET",
        "/api/v1/threads/thd-1/events?afterSeq=0",
        &[("Host", host), ("Authorization", &auth_header)],
        None,
    )
    .await;
    assert_eq!(legacy_after_seq.status, 400);
    assert_eq!(
        legacy_after_seq.json::<DomainErrorEnvelope>().code,
        ErrorCode::InvalidInput
    );

    let oversized_id = format!("/api/v1/projects/{}", "p".repeat(129));
    let bad_path_id = send_raw_http(
        server.addr,
        "GET",
        &oversized_id,
        &[("Host", host), ("Authorization", &auth_header)],
        None,
    )
    .await;
    assert_eq!(bad_path_id.status, 400);
    assert_eq!(
        bad_path_id.json::<DomainErrorEnvelope>().code,
        ErrorCode::InvalidInput
    );

    let unknown_api = send_raw_http(
        server.addr,
        "GET",
        "/api/v1/does-not-exist",
        &[("Host", host), ("Authorization", &auth_header)],
        None,
    )
    .await;
    assert_eq!(unknown_api.status, 404);
    let not_found_env: DomainErrorEnvelope = unknown_api.json();
    assert_eq!(not_found_env.code, ErrorCode::NotFound);
    let _workspace_used = &server.workspace_dir;
    let _val: Value = json!({});

    server.shutdown().await;
}

type WsStream =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn connect_ws(
    addr: SocketAddr,
    headers: &[(&str, &str)],
) -> Result<WsStream, tokio_tungstenite::tungstenite::Error> {
    let url = format!("ws://{addr}/ws");
    let mut req = url.into_client_request().expect("valid ws url");
    for (k, v) in headers {
        let name =
            tokio_tungstenite::tungstenite::http::header::HeaderName::from_bytes(k.as_bytes())
                .expect("valid header name");
        let val = HeaderValue::from_str(v).expect("valid header value");
        req.headers_mut().insert(name, val);
    }
    let (stream, _) = tokio_tungstenite::connect_async(req).await?;
    Ok(stream)
}

async fn ws_send_json(ws: &mut WsStream, value: &impl serde::Serialize) {
    let text = serde_json::to_string(value).expect("serialize ws frame");
    ws.send(TungsteniteMessage::Text(text.into()))
        .await
        .expect("send ws frame");
}

async fn ws_next_frame(ws: &mut WsStream, timeout: Duration) -> WsServerControlFrame {
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        assert!(!remaining.is_zero(), "timed out waiting for WS text frame");
        let msg = tokio::time::timeout(remaining, ws.next())
            .await
            .expect("timed out waiting for WS message")
            .expect("WS stream ended unexpectedly")
            .expect("WS read error");
        match msg {
            TungsteniteMessage::Text(text) => {
                return serde_json::from_str::<WsServerControlFrame>(&text).unwrap_or_else(|err| {
                    panic!("invalid WsServerControlFrame JSON: {err}; raw={text}")
                });
            }
            TungsteniteMessage::Ping(_) | TungsteniteMessage::Pong(_) => continue,
            other => panic!("expected text frame, got {other:?}"),
        }
    }
}

async fn ws_expect_close_code(ws: &mut WsStream, timeout: Duration) -> u16 {
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        assert!(!remaining.is_zero(), "timed out waiting for WS close frame");
        let msg = tokio::time::timeout(remaining, ws.next())
            .await
            .expect("timed out waiting for WS close")
            .expect("WS stream ended without close frame")
            .expect("WS close read error");
        if let TungsteniteMessage::Close(Some(frame)) = msg {
            return u16::from(frame.code);
        }
    }
}

#[tokio::test]
async fn ws_handshake_auth_timeout_4001_instance_mismatch_and_pty_coalescing() {
    let server = TestServer::start_with_options(
        DaemonEnvMode::Development,
        Duration::from_millis(150),
        512,
        Duration::from_millis(32),
        vec![],
    )
    .await;

    // 1. Disallowed Origin rejected with 403 before WS upgrade.
    let evil_err = connect_ws(server.addr, &[("Origin", "https://evil.example")])
        .await
        .expect_err("evil origin must reject WS upgrade");
    match evil_err {
        tokio_tungstenite::tungstenite::Error::Http(resp) => {
            assert_eq!(resp.status().as_u16(), 403);
        }
        other => panic!("expected HTTP 403 rejection, got {other:?}"),
    }

    // 2. Bad token, non-auth first frame, and auth timeout all yield auth_error + close 4001.
    let mut bad_token_ws = connect_ws(server.addr, &[]).await.expect("connect ws");
    ws_send_json(
        &mut bad_token_ws,
        &WsClientFrame::Auth {
            token: "wrong-token".to_owned(),
        },
    )
    .await;
    match ws_next_frame(&mut bad_token_ws, Duration::from_secs(2)).await {
        WsServerControlFrame::AuthError { error } => {
            assert_eq!(error.code, ErrorCode::Unauthorized);
        }
        other => panic!("expected auth_error, got {other:?}"),
    }
    assert_eq!(
        ws_expect_close_code(&mut bad_token_ws, Duration::from_secs(2)).await,
        4001
    );

    let mut non_auth_ws = connect_ws(server.addr, &[]).await.expect("connect ws");
    ws_send_json(
        &mut non_auth_ws,
        &WsClientFrame::Subscribe {
            channel: WsChannel::HostStatus,
            last_seq: None,
            daemon_instance_id: None,
        },
    )
    .await;
    assert!(matches!(
        ws_next_frame(&mut non_auth_ws, Duration::from_secs(2)).await,
        WsServerControlFrame::AuthError { .. }
    ));
    assert_eq!(
        ws_expect_close_code(&mut non_auth_ws, Duration::from_secs(2)).await,
        4001
    );

    let mut timeout_ws = connect_ws(server.addr, &[]).await.expect("connect ws");
    assert!(matches!(
        ws_next_frame(&mut timeout_ws, Duration::from_secs(2)).await,
        WsServerControlFrame::AuthError { .. }
    ));
    assert_eq!(
        ws_expect_close_code(&mut timeout_ws, Duration::from_secs(2)).await,
        4001
    );

    // 3. Valid auth -> auth_ok, ping -> pong, instance_mismatch, and real PtyPool 32ms coalescing.
    let mut ws = connect_ws(server.addr, &[]).await.expect("connect ws");
    ws_send_json(
        &mut ws,
        &WsClientFrame::Auth {
            token: server.token.clone(),
        },
    )
    .await;
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::AuthOk {
            daemon_instance_id: server.state.daemon_instance_id.clone(),
        }
    );

    ws_send_json(
        &mut ws,
        &WsClientFrame::Ping {
            timestamp: Some("2026-12-26T00:00:00.000Z".to_owned()),
        },
    )
    .await;
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::Pong {
            timestamp: "2026-12-26T00:00:00.000Z".to_owned(),
        }
    );

    let wrong_id = DaemonInstanceId::new("daemon-other-99").unwrap();
    ws_send_json(
        &mut ws,
        &WsClientFrame::Subscribe {
            channel: WsChannel::HostStatus,
            last_seq: Some(0),
            daemon_instance_id: Some(wrong_id.clone()),
        },
    )
    .await;
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::InstanceMismatch {
            expected_daemon_instance_id: wrong_id,
            actual_daemon_instance_id: server.state.daemon_instance_id.clone(),
        }
    );

    // Subscribe to pty.output and write rapid bursts to a real PtyPool session.
    ws_send_json(
        &mut ws,
        &WsClientFrame::Subscribe {
            channel: WsChannel::PtyOutput,
            last_seq: None,
            daemon_instance_id: Some(server.state.daemon_instance_id.clone()),
        },
    )
    .await;
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::ReplayComplete {
            channel: WsChannel::PtyOutput,
            latest_seq: 0,
        }
    );

    let shell = if cfg!(windows) { "cmd.exe" } else { "/bin/sh" };
    let session = server
        .state
        .pty_pool
        .create(PtyCreateOptions {
            shell: Some(shell.to_owned()),
            ..Default::default()
        })
        .await
        .expect("spawn real pty");
    let burst_cmd = if cfg!(windows) {
        "echo MALTOR_BURST_1 & echo MALTOR_BURST_2 & echo MALTOR_BURST_3\r\n"
    } else {
        "printf 'MALTOR_BURST_1\\n'; printf 'MALTOR_BURST_2\\n'; printf 'MALTOR_BURST_3\\n'\n"
    };
    server
        .state
        .pty_pool
        .write(&session.pty_id, burst_cmd.as_bytes())
        .await
        .expect("write pty burst");

    let mut combined = String::new();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
    while tokio::time::Instant::now() < deadline && !combined.contains("MALTOR_BURST_3") {
        let frame = ws_next_frame(&mut ws, Duration::from_secs(2)).await;
        if let WsServerControlFrame::Event { event } = frame {
            assert_eq!(event.stream, WsChannel::PtyOutput);
            assert_eq!(event.event_type, "pty.output");
            let payload: PtyOutputPayload = serde_json::from_value(event.payload).unwrap();
            if payload.pty_id == session.pty_id {
                combined.push_str(&payload.chunk);
            }
        }
    }
    assert!(
        combined.contains("MALTOR_BURST_1")
            && combined.contains("MALTOR_BURST_2")
            && combined.contains("MALTOR_BURST_3"),
        "expected all PTY bursts coalesced over /ws, got: {combined:?}"
    );

    server.shutdown().await;
}

async fn start_ws_hub_server() -> (TestServer, Arc<WsHub>) {
    let temp_dir = tempfile::tempdir().expect("create temp dir");
    let db_path = temp_dir.path().join("data").join("maltor.sqlite");
    let workspace_dir = temp_dir.path().join("workspace");
    std::fs::create_dir_all(&workspace_dir).expect("create workspace dir");

    let (storage, _) = StorageClient::open(StorageOpenOptions::file(&db_path))
        .await
        .expect("open real SQLite WAL storage");

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind ephemeral loopback TCP listener");
    let addr = listener.local_addr().expect("local_addr");
    let host_header = format!("127.0.0.1:{}", addr.port());

    let daemon_instance_id = DaemonInstanceId::new("daemon-ring-1").unwrap();
    let registry = ProcessRegistry::new();
    let spawner = Arc::new(RegistryAgentSpawner::new(registry.clone()));
    let resolver = Arc::new(StaticCommandLaunchResolver::new(
        node_command(),
        vec![fake_acp_agent_path().to_string_lossy().into_owned()],
    ));

    let domains = DomainServices::new(DomainServicesConfig::new(
        daemon_instance_id.clone(),
        storage,
        spawner,
        resolver,
    ));
    let pty_pool = PtyPool::new(PtyPoolOptions::default());
    let token_store = Arc::new(TokenStore::new(Some(TEST_TOKEN.to_owned())).unwrap());
    let origin_host_policy = Arc::new(
        OriginHostPolicy::for_bind("127.0.0.1", addr.port(), DaemonEnvMode::Development, vec![])
            .unwrap(),
    );
    let capabilities = SystemCapabilities {
        acp_v1: true,
        mcp_streamable_http: true,
        pty: true,
        web_static: false,
    };

    let state = MaltordState::new(
        daemon_instance_id,
        domains,
        pty_pool,
        registry,
        token_store,
        origin_host_policy,
        capabilities,
    );

    let (ws_router, hub) = build_ws_router_with_hub(state.clone());
    let router = http::apply_security_layer(ws_router, state.clone());
    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let server_task = tokio::spawn(async move {
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(async move {
                let _ = shutdown_rx.await;
            })
            .await;
    });

    (
        TestServer {
            addr,
            host_header,
            token: TEST_TOKEN.to_owned(),
            state,
            workspace_dir,
            shutdown_tx: Some(shutdown_tx),
            server_task: Some(server_task),
            _temp_dir: temp_dir,
        },
        hub,
    )
}

#[tokio::test]
async fn ws_512_ring_overflow_replay_too_old_instance_mismatch_precedence_and_exact_replay() {
    let (server, hub) = start_ws_hub_server().await;
    let auth_header = format!("Bearer {}", server.token);

    // 1. Pre-upgrade invalid Bearer token -> auth_error + close 4001.
    let mut bad_upgrade_ws = connect_ws(server.addr, &[("Authorization", "Bearer invalid")])
        .await
        .expect("upgrade completes then fails auth");
    assert!(matches!(
        ws_next_frame(&mut bad_upgrade_ws, Duration::from_secs(2)).await,
        WsServerControlFrame::AuthError { .. }
    ));
    assert_eq!(
        ws_expect_close_code(&mut bad_upgrade_ws, Duration::from_secs(2)).await,
        4001
    );

    // 2. Malformed JSON & legacy afterSeq before auth -> auth_error + close 4001.
    for raw_bad in [
        "{bad-json",
        r#"{"type":"subscribe","channel":"host.status","afterSeq":0}"#,
    ] {
        let mut ws = connect_ws(server.addr, &[]).await.expect("connect ws");
        ws.send(TungsteniteMessage::Text(raw_bad.into()))
            .await
            .unwrap();
        assert!(matches!(
            ws_next_frame(&mut ws, Duration::from_secs(2)).await,
            WsServerControlFrame::AuthError { .. }
        ));
        assert_eq!(
            ws_expect_close_code(&mut ws, Duration::from_secs(2)).await,
            4001
        );
    }

    // 3. Publish 520 events (>512 ring capacity) so oldestAvailableSeq == 9, latestSeq == 520.
    for seq_idx in 1..=519_u64 {
        let env = hub.publish(
            WsChannel::HostStatus,
            "host.status",
            json!({
                "activeRuns": 0,
                "pendingApprovals": 0,
                "uptimeMs": seq_idx * 10
            }),
        );
        assert_eq!(env.seq, seq_idx);
    }
    let snapshot_env = hub.publish_host_status_snapshot().await;
    assert_eq!(snapshot_env.seq, 520);

    // 4. Pre-upgrade valid Bearer -> immediate AuthOk.
    let mut ws = connect_ws(server.addr, &[("Authorization", &auth_header)])
        .await
        .expect("connect ws");
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::AuthOk {
            daemon_instance_id: server.state.daemon_instance_id.clone(),
        }
    );

    // Legacy afterSeq post-auth is ignored safely without closing or crashing.
    ws.send(TungsteniteMessage::Text(
        r#"{"type":"subscribe","channel":"host.status","afterSeq":0}"#.into(),
    ))
    .await
    .unwrap();
    ws_send_json(
        &mut ws,
        &WsClientFrame::Ping {
            timestamp: Some("2026-12-26T00:00:01.000Z".to_owned()),
        },
    )
    .await;
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::Pong {
            timestamp: "2026-12-26T00:00:01.000Z".to_owned(),
        }
    );

    // 5. daemonInstanceId mismatch MUST be checked BEFORE lastSeq on overflowed ring.
    let wrong_id = DaemonInstanceId::new("daemon-stale-999").unwrap();
    ws_send_json(
        &mut ws,
        &WsClientFrame::Subscribe {
            channel: WsChannel::HostStatus,
            last_seq: Some(0),
            daemon_instance_id: Some(wrong_id.clone()),
        },
    )
    .await;
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::InstanceMismatch {
            expected_daemon_instance_id: wrong_id,
            actual_daemon_instance_id: server.state.daemon_instance_id.clone(),
        }
    );

    // 6. Valid daemonInstanceId with lastSeq: 0 -> replay_too_old { oldestAvailableSeq: 9, latestSeq: 520 }.
    ws_send_json(
        &mut ws,
        &WsClientFrame::Subscribe {
            channel: WsChannel::HostStatus,
            last_seq: Some(0),
            daemon_instance_id: Some(server.state.daemon_instance_id.clone()),
        },
    )
    .await;
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::ReplayTooOld {
            channel: WsChannel::HostStatus,
            oldest_available_seq: 9,
            latest_seq: 520,
        }
    );

    // 7. Valid daemonInstanceId with lastSeq: 515 -> exact 5 events (516..=520) + replay_complete.
    ws_send_json(
        &mut ws,
        &WsClientFrame::Subscribe {
            channel: WsChannel::HostStatus,
            last_seq: Some(515),
            daemon_instance_id: Some(server.state.daemon_instance_id.clone()),
        },
    )
    .await;
    let mut replayed_seqs = Vec::new();
    for _ in 0..5 {
        match ws_next_frame(&mut ws, Duration::from_secs(2)).await {
            WsServerControlFrame::Event { event } => replayed_seqs.push(event.seq),
            other => panic!("expected replayed event, got {other:?}"),
        }
    }
    assert_eq!(replayed_seqs, vec![516, 517, 518, 519, 520]);
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::ReplayComplete {
            channel: WsChannel::HostStatus,
            latest_seq: 520,
        }
    );

    // 8. Unsubscribe stops further host.status delivery.
    ws_send_json(
        &mut ws,
        &WsClientFrame::Unsubscribe {
            channel: WsChannel::HostStatus,
        },
    )
    .await;
    // Synchronize via ping->pong so the server has processed unsubscribe.
    ws_send_json(
        &mut ws,
        &WsClientFrame::Ping {
            timestamp: Some("2026-12-26T00:00:02.000Z".to_owned()),
        },
    )
    .await;
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::Pong {
            timestamp: "2026-12-26T00:00:02.000Z".to_owned(),
        }
    );
    let _ = hub.publish(
        WsChannel::HostStatus,
        "host.status",
        json!({"activeRuns": 0, "pendingApprovals": 0, "uptimeMs": 9999}),
    );
    ws_send_json(
        &mut ws,
        &WsClientFrame::Ping {
            timestamp: Some("2026-12-26T00:00:03.000Z".to_owned()),
        },
    )
    .await;
    // Next frame must be Pong directly (no event 521).
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::Pong {
            timestamp: "2026-12-26T00:00:03.000Z".to_owned(),
        }
    );

    // 9. Per-ptyId coalescing never merges across PTYs and flushes early at 64 KiB.
    ws_send_json(
        &mut ws,
        &WsClientFrame::Subscribe {
            channel: WsChannel::PtyOutput,
            last_seq: None,
            daemon_instance_id: None,
        },
    )
    .await;
    assert_eq!(
        ws_next_frame(&mut ws, Duration::from_secs(2)).await,
        WsServerControlFrame::ReplayComplete {
            channel: WsChannel::PtyOutput,
            latest_seq: 0,
        }
    );

    hub.enqueue_pty_output("pty-a", "A1-");
    hub.enqueue_pty_output("pty-b", "B1-");
    hub.enqueue_pty_output("pty-a", "A2-");
    hub.enqueue_pty_output("pty-b", "B2");
    hub.enqueue_pty_output("pty-a", "A3");

    let mut payloads = Vec::new();
    for _ in 0..2 {
        match ws_next_frame(&mut ws, Duration::from_secs(2)).await {
            WsServerControlFrame::Event { event } => {
                payloads.push(serde_json::from_value::<PtyOutputPayload>(event.payload).unwrap());
            }
            other => panic!("expected coalesced pty.output event, got {other:?}"),
        }
    }
    assert!(payloads.contains(&PtyOutputPayload {
        pty_id: "pty-a".to_owned(),
        chunk: "A1-A2-A3".to_owned(),
    }));
    assert!(payloads.contains(&PtyOutputPayload {
        pty_id: "pty-b".to_owned(),
        chunk: "B1-B2".to_owned(),
    }));

    // 64 KiB early flush check
    let big_chunk = "Z".repeat(65 * 1024);
    hub.enqueue_pty_output("pty-big", big_chunk.clone());
    match ws_next_frame(&mut ws, Duration::from_secs(2)).await {
        WsServerControlFrame::Event { event } => {
            let payload: PtyOutputPayload = serde_json::from_value(event.payload).unwrap();
            assert_eq!(payload.pty_id, "pty-big");
            assert_eq!(payload.chunk.len(), 65 * 1024);
        }
        other => panic!("expected early-flushed pty.output event, got {other:?}"),
    }

    server.shutdown().await;
}

async fn api_json_request(
    server: &TestServer,
    method: &str,
    path: &str,
    body: Option<&Value>,
) -> RawHttpResponse {
    let auth_header = format!("Bearer {}", server.token);
    let payload = body.map(|v| serde_json::to_vec(v).unwrap());
    let mut headers = vec![
        ("Host", server.host_header.as_str()),
        ("Authorization", auth_header.as_str()),
    ];
    if payload.is_some() {
        headers.push(("Content-Type", "application/json"));
    }
    send_raw_http(server.addr, method, path, &headers, payload.as_deref()).await
}

async fn collect_thread_events_until(
    ws: &mut WsStream,
    stop_type: ThreadEventType,
    timeout: Duration,
) -> (Vec<WsServerEventEnvelope>, Vec<ThreadEvent>) {
    let mut envelopes = Vec::new();
    let mut events = Vec::new();
    let deadline = tokio::time::Instant::now() + timeout;

    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        assert!(
            !remaining.is_zero(),
            "timed out waiting for thread event {stop_type:?}; collected={:?}",
            events
                .iter()
                .map(ThreadEvent::event_type)
                .collect::<Vec<_>>()
        );
        let frame = ws_next_frame(ws, remaining).await;
        if let WsServerControlFrame::Event { event } = frame {
            if event.event_type == "approval.updated" || event.event_type == "host.status" {
                continue;
            }
            let parsed: ThreadEvent = serde_json::from_value(event.payload.clone())
                .unwrap_or_else(|err| panic!("invalid ThreadEvent payload: {err}; env={event:?}"));
            let done = parsed.event_type() == stop_type;
            envelopes.push(event);
            events.push(parsed);
            if done {
                return (envelopes, events);
            }
        }
    }
}

#[tokio::test]
async fn end_to_end_agent_business_loop_http_ws_sqlite_approval_replay_interrupt_and_cleanup() {
    let server = TestServer::start().await;
    let auth_header = format!("Bearer {}", server.token);

    // 1. Project CRUD (POST 201, GET 200, PATCH 200, LIST 200) & Thread create (201) + list (200).
    let create_proj_res = api_json_request(
        &server,
        "POST",
        "/api/v1/projects",
        Some(&json!({
            "name": "Maltor Core",
            "directories": [server.workspace_dir.to_string_lossy()]
        })),
    )
    .await;
    assert_eq!(create_proj_res.status, 201);
    let project: Project = create_proj_res.json();

    let get_proj = api_json_request(
        &server,
        "GET",
        &format!("/api/v1/projects/{}", project.id),
        None,
    )
    .await;
    assert_eq!(get_proj.status, 200);
    assert_eq!(get_proj.json::<Project>().id, project.id);

    let patch_proj = api_json_request(
        &server,
        "PATCH",
        &format!("/api/v1/projects/{}", project.id),
        Some(&json!({ "name": "Maltor Engine" })),
    )
    .await;
    assert_eq!(patch_proj.status, 200);
    assert_eq!(patch_proj.json::<Project>().name, "Maltor Engine");

    let list_proj = api_json_request(&server, "GET", "/api/v1/projects", None).await;
    assert_eq!(list_proj.status, 200);
    assert_eq!(list_proj.json::<ProjectListOutput>().projects.len(), 1);

    let create_thread_res = api_json_request(
        &server,
        "POST",
        "/api/v1/threads",
        Some(&json!({
            "projectId": project.id,
            "title": "Parity approval loop"
        })),
    )
    .await;
    assert_eq!(create_thread_res.status, 201);
    let thread: Thread = create_thread_res.json();

    let list_threads = api_json_request(
        &server,
        "GET",
        &format!("/api/v1/threads?projectId={}", project.id),
        None,
    )
    .await;
    assert_eq!(list_threads.status, 200);
    assert_eq!(list_threads.json::<ThreadListOutput>().threads.len(), 1);

    // 2. Connect & subscribe /ws (`host.status`) before triggering agent turn.
    let mut ws1 = connect_ws(server.addr, &[("Authorization", &auth_header)])
        .await
        .expect("connect ws1");
    assert_eq!(
        ws_next_frame(&mut ws1, Duration::from_secs(2)).await,
        WsServerControlFrame::AuthOk {
            daemon_instance_id: server.state.daemon_instance_id.clone(),
        }
    );
    ws_send_json(
        &mut ws1,
        &WsClientFrame::Subscribe {
            channel: WsChannel::HostStatus,
            last_seq: None,
            daemon_instance_id: Some(server.state.daemon_instance_id.clone()),
        },
    )
    .await;
    assert_eq!(
        ws_next_frame(&mut ws1, Duration::from_secs(2)).await,
        WsServerControlFrame::ReplayComplete {
            channel: WsChannel::HostStatus,
            latest_seq: 0,
        }
    );

    // 3. Send NEED_PERMISSION + idempotent retry (identical runId) + 409 conflict on changed payload.
    let send_1 = api_json_request(
        &server,
        "POST",
        &format!("/api/v1/threads/{}/messages", thread.id),
        Some(&json!({
            "idempotencyKey": "idem-perm-1",
            "content": "NEED_PERMISSION"
        })),
    )
    .await;
    assert_eq!(send_1.status, 200);
    let send_out_1: ThreadSendMessageOutput = send_1.json();

    let send_retry = api_json_request(
        &server,
        "POST",
        &format!("/api/v1/threads/{}/messages", thread.id),
        Some(&json!({
            "idempotencyKey": "idem-perm-1",
            "content": "NEED_PERMISSION"
        })),
    )
    .await;
    assert_eq!(send_retry.status, 200);
    let send_out_retry: ThreadSendMessageOutput = send_retry.json();
    assert_eq!(send_out_retry.run_id, send_out_1.run_id);
    assert_eq!(send_out_retry.user_turn.id, send_out_1.user_turn.id);
    assert_eq!(
        send_out_retry.assistant_turn.id,
        send_out_1.assistant_turn.id
    );

    let send_conflict = api_json_request(
        &server,
        "POST",
        &format!("/api/v1/threads/{}/messages", thread.id),
        Some(&json!({
            "idempotencyKey": "idem-perm-1",
            "content": "DIFFERENT_CONTENT"
        })),
    )
    .await;
    assert_eq!(send_conflict.status, 409);
    assert_eq!(
        send_conflict.json::<DomainErrorEnvelope>().code,
        ErrorCode::IdempotencyConflict
    );

    // 4. Receive live turn.started & approval.requested over WS, check pending approvals.
    let (_before_envs, before_events) = collect_thread_events_until(
        &mut ws1,
        ThreadEventType::ApprovalRequested,
        Duration::from_secs(10),
    )
    .await;
    assert_eq!(
        before_events
            .iter()
            .map(ThreadEvent::event_type)
            .collect::<Vec<_>>(),
        vec![
            ThreadEventType::TurnStarted,
            ThreadEventType::ApprovalRequested
        ]
    );
    let approval_id = match before_events.last().unwrap() {
        ThreadEvent::ApprovalRequested { payload, .. } => payload.approval.id.clone(),
        other => panic!("expected ApprovalRequested, got {other:?}"),
    };

    let pending_res = api_json_request(
        &server,
        "GET",
        &format!("/api/v1/approvals/pending?threadId={}", thread.id),
        None,
    )
    .await;
    assert_eq!(pending_res.status, 200);
    let pending: ApprovalListPendingOutput = pending_res.json();
    assert_eq!(pending.approvals.len(), 1);
    assert_eq!(pending.approvals[0].id, approval_id);

    // 5. Resolve approval (approved_once) and verify live approval.resolved, text.delta, turn.completed.
    let resolve_res = api_json_request(
        &server,
        "POST",
        &format!("/api/v1/approvals/{approval_id}/resolve"),
        Some(&json!({
            "decision": "approved_once",
            "reason": "Approved in parity suite"
        })),
    )
    .await;
    assert_eq!(resolve_res.status, 200);
    let resolved: ApprovalRequest = resolve_res.json();
    assert_eq!(resolved.status, ApprovalStatus::ApprovedOnce);

    // Double-resolve must fail with 409 Conflict.
    let dup_resolve = api_json_request(
        &server,
        "POST",
        &format!("/api/v1/approvals/{approval_id}/resolve"),
        Some(&json!({ "decision": "denied" })),
    )
    .await;
    assert_eq!(dup_resolve.status, 409);
    assert_eq!(
        dup_resolve.json::<DomainErrorEnvelope>().code,
        ErrorCode::Conflict
    );

    let (after_envs, after_events) = collect_thread_events_until(
        &mut ws1,
        ThreadEventType::TurnCompleted,
        Duration::from_secs(10),
    )
    .await;
    assert_eq!(
        after_events
            .iter()
            .map(ThreadEvent::event_type)
            .collect::<Vec<_>>(),
        vec![
            ThreadEventType::ApprovalResolved,
            ThreadEventType::TextDelta,
            ThreadEventType::TurnCompleted,
        ]
    );
    match &after_events[1] {
        ThreadEvent::TextDelta { payload, .. } => {
            assert_eq!(payload.delta, "permission:selected:allow_once");
        }
        other => panic!("expected TextDelta, got {other:?}"),
    }

    let turn1_end_ws_seq = after_envs.last().unwrap().seq;
    let turn1_end_db_seq = after_events.last().unwrap().seq();

    let thread_get_res = api_json_request(
        &server,
        "GET",
        &format!("/api/v1/threads/{}", thread.id),
        None,
    )
    .await;
    assert_eq!(thread_get_res.status, 200);
    let thread_get: ThreadGetOutput = thread_get_res.json();
    assert_eq!(thread_get.thread.status, ThreadStatus::Idle);
    assert!(thread_get.pending_approvals.is_empty());
    let assistant_turn = thread_get
        .turns
        .iter()
        .find(|t| t.role == TurnRole::Assistant)
        .expect("assistant turn present");
    assert_eq!(assistant_turn.content, "permission:selected:allow_once");

    // 6. Disconnect WS, trigger Turn 2 offline, reconnect with lastSeq & verify HTTP + WS cursor replay.
    let _ = ws1.close(None).await;
    drop(ws1);

    let send_2 = api_json_request(
        &server,
        "POST",
        &format!("/api/v1/threads/{}/messages", thread.id),
        Some(&json!({
            "idempotencyKey": "idem-offline-2",
            "content": "SECOND_OFFLINE"
        })),
    )
    .await;
    assert_eq!(send_2.status, 200);

    // Wait for Turn 2 completion in SQLite via HTTP events endpoint with lastSeq cursor.
    let db_replay = {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
        loop {
            let res = api_json_request(
                &server,
                "GET",
                &format!(
                    "/api/v1/threads/{}/events?lastSeq={turn1_end_db_seq}&limit=100",
                    thread.id
                ),
                None,
            )
            .await;
            assert_eq!(res.status, 200);
            let out: ThreadListEventsOutput = res.json();
            if out
                .events
                .iter()
                .any(|e| e.event_type() == ThreadEventType::TurnCompleted)
            {
                break out;
            }
            assert!(
                tokio::time::Instant::now() < deadline,
                "timed out waiting for Turn 2 turn.completed in SQLite"
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };

    assert!(db_replay.events.iter().all(|e| e.seq() > turn1_end_db_seq));
    let db_event_ids: HashSet<_> = db_replay.events.iter().map(|e| e.id().clone()).collect();
    assert_eq!(db_event_ids.len(), db_replay.events.len());
    assert!(db_replay.events.windows(2).all(|w| w[1].seq() > w[0].seq()));

    // Reconnect WS with turn1_end_ws_seq and verify exact replay with zero duplicates.
    let mut ws2 = connect_ws(server.addr, &[("Authorization", &auth_header)])
        .await
        .expect("connect ws2");
    assert_eq!(
        ws_next_frame(&mut ws2, Duration::from_secs(2)).await,
        WsServerControlFrame::AuthOk {
            daemon_instance_id: server.state.daemon_instance_id.clone(),
        }
    );
    ws_send_json(
        &mut ws2,
        &WsClientFrame::Subscribe {
            channel: WsChannel::HostStatus,
            last_seq: Some(turn1_end_ws_seq),
            daemon_instance_id: Some(server.state.daemon_instance_id.clone()),
        },
    )
    .await;

    let mut replayed_envs = Vec::new();
    let mut replayed_thread_events = Vec::new();
    loop {
        match ws_next_frame(&mut ws2, Duration::from_secs(5)).await {
            WsServerControlFrame::ReplayComplete { channel, .. } => {
                assert_eq!(channel, WsChannel::HostStatus);
                break;
            }
            WsServerControlFrame::Event { event } => {
                assert!(event.seq > turn1_end_ws_seq);
                if event.event_type != "approval.updated" && event.event_type != "host.status" {
                    let parsed: ThreadEvent =
                        serde_json::from_value(event.payload.clone()).unwrap();
                    replayed_thread_events.push(parsed);
                }
                replayed_envs.push(event);
            }
            other => panic!("unexpected frame during WS replay: {other:?}"),
        }
    }

    let ws_event_ids: HashSet<_> = replayed_envs.iter().map(|e| e.event_id.clone()).collect();
    assert_eq!(ws_event_ids.len(), replayed_envs.len());
    assert!(replayed_envs.windows(2).all(|w| w[1].seq > w[0].seq));
    assert_eq!(replayed_thread_events, db_replay.events);

    // 7. Trigger CANCEL_ME and verify POST /api/v1/threads/{id}/interrupt terminates the run cleanly.
    let send_cancel = api_json_request(
        &server,
        "POST",
        &format!("/api/v1/threads/{}/messages", thread.id),
        Some(&json!({
            "idempotencyKey": "idem-cancel-3",
            "content": "CANCEL_ME"
        })),
    )
    .await;
    assert_eq!(send_cancel.status, 200);

    let (_, cancel_started) = collect_thread_events_until(
        &mut ws2,
        ThreadEventType::TextDelta,
        Duration::from_secs(10),
    )
    .await;
    assert!(cancel_started.iter().any(|e| matches!(
        e,
        ThreadEvent::TextDelta { payload, .. } if payload.delta.contains("starting long turn")
    )));

    let interrupt_res = api_json_request(
        &server,
        "POST",
        &format!("/api/v1/threads/{}/interrupt", thread.id),
        None,
    )
    .await;
    assert_eq!(interrupt_res.status, 200);
    let interrupted: ThreadInterruptOutput = interrupt_res.json();
    assert!(interrupted.interrupted);
    assert_eq!(interrupted.status, ThreadStatus::Interrupted);

    let (_, after_interrupt) = collect_thread_events_until(
        &mut ws2,
        ThreadEventType::TurnCompleted,
        Duration::from_secs(10),
    )
    .await;
    assert!(after_interrupt.iter().any(|e| matches!(
        e,
        ThreadEvent::TurnCompleted { payload, .. } if payload.stop_reason == "cancelled"
    )));

    // 8. Delete project -> 200 deleted:true -> subsequent GET returns 404 NOT_FOUND JSON envelope.
    let del_res = api_json_request(
        &server,
        "DELETE",
        &format!("/api/v1/projects/{}", project.id),
        None,
    )
    .await;
    assert_eq!(del_res.status, 200);
    let del_out: ProjectDeleteOutput = del_res.json();
    assert_eq!(del_out.project_id, project.id);
    assert!(del_out.deleted);

    let missing_proj = api_json_request(
        &server,
        "GET",
        &format!("/api/v1/projects/{}", project.id),
        None,
    )
    .await;
    assert_eq!(missing_proj.status, 404);
    assert_eq!(
        missing_proj.json::<DomainErrorEnvelope>().code,
        ErrorCode::NotFound
    );

    // 9. Clean shutdown with zero leaked child processes or PTY sessions.
    let _ = ws2.close(None).await;
    drop(ws2);
    let registry = server.state.process_registry.clone();
    let pty_pool = server.state.pty_pool.clone();
    server.shutdown().await;
    assert_eq!(
        registry.active_count(),
        0,
        "expected zero leaked subprocesses after shutdown"
    );
    assert!(
        pty_pool.list().is_empty(),
        "expected zero leaked PTY sessions after shutdown"
    );
}
