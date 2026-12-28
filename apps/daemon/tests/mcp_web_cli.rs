#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use maltor_contract::errors::{DomainErrorEnvelope, ErrorCode};
use maltor_contract::ids::DaemonInstanceId;
use maltor_contract::rpc::system::SystemCapabilities;
use maltor_daemon_core::ProcessRegistry;
use maltor_daemon_core::domains::{
    DomainServices, DomainServicesConfig, StaticCommandLaunchResolver,
};
use maltor_daemon_core::pty::{PtyPool, PtyPoolOptions};
use maltor_daemon_core::runtime::{DaemonEnvMode, OriginHostPolicy, TokenStore};
use maltor_daemon_core::spawner::RegistryAgentSpawner;
use maltor_daemon_core::storage::StorageClient;
use maltord::MaltordState;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

struct RawHttpResponse {
    status: u16,
    headers: BTreeMap<String, String>,
    body: String,
}

async fn raw_http_request(
    port: u16,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: Option<&str>,
) -> RawHttpResponse {
    let mut stream = TcpStream::connect(("127.0.0.1", port))
        .await
        .expect("connect loopback test server");
    let body_bytes = body.unwrap_or("").as_bytes();
    let mut req = format!("{method} {path} HTTP/1.1\r\n");
    let has_host = headers
        .iter()
        .any(|(name, _)| name.eq_ignore_ascii_case("host"));
    if !has_host {
        req.push_str(&format!("Host: 127.0.0.1:{port}\r\n"));
    }
    req.push_str("Connection: close\r\n");
    if !body_bytes.is_empty() || method == "POST" {
        req.push_str(&format!("Content-Length: {}\r\n", body_bytes.len()));
    }
    for (k, v) in headers {
        req.push_str(&format!("{k}: {v}\r\n"));
    }
    req.push_str("\r\n");

    stream.write_all(req.as_bytes()).await.unwrap();
    if !body_bytes.is_empty() {
        stream.write_all(body_bytes).await.unwrap();
    }
    stream.flush().await.unwrap();

    let mut raw = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        match stream.read(&mut chunk).await {
            Ok(0) => break,
            Ok(n) => raw.extend_from_slice(&chunk[..n]),
            Err(err) if err.kind() == std::io::ErrorKind::ConnectionReset && !raw.is_empty() => {
                break;
            }
            Err(err) => panic!("read HTTP response failed: {err}"),
        }
    }
    let text = String::from_utf8(raw).expect("valid utf-8 response");
    let (head, raw_body) = text
        .split_once("\r\n\r\n")
        .expect("HTTP response header separator");
    let mut lines = head.split("\r\n");
    let status_line = lines.next().expect("status line");
    let status: u16 = status_line
        .split_whitespace()
        .nth(1)
        .expect("status code")
        .parse()
        .expect("numeric status");

    let mut resp_headers = BTreeMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            resp_headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_owned());
        }
    }

    let decoded_body = if resp_headers
        .get("transfer-encoding")
        .is_some_and(|v| v.to_ascii_lowercase().contains("chunked"))
    {
        decode_chunked(raw_body)
    } else {
        raw_body.to_owned()
    };

    RawHttpResponse {
        status,
        headers: resp_headers,
        body: decoded_body,
    }
}

fn decode_chunked(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut pos = 0usize;
    let mut out = Vec::new();
    while pos < bytes.len() {
        let Some(crlf) = bytes[pos..].windows(2).position(|w| w == b"\r\n") else {
            break;
        };
        let size_line = std::str::from_utf8(&bytes[pos..pos + crlf]).unwrap_or("0");
        let size_hex = size_line.split(';').next().unwrap_or("0").trim();
        let size = usize::from_str_radix(size_hex, 16).unwrap_or(0);
        pos += crlf + 2;
        if size == 0 {
            break;
        }
        let end = (pos + size).min(bytes.len());
        out.extend_from_slice(&bytes[pos..end]);
        pos = (end + 2).min(bytes.len());
    }
    String::from_utf8(out).unwrap()
}

fn extract_jsonrpc_body(raw_body: &str) -> serde_json::Value {
    let json_str = raw_body
        .lines()
        .find_map(|line| line.strip_prefix("data:").map(str::trim))
        .unwrap_or_else(|| raw_body.trim());
    serde_json::from_str(json_str).expect("valid JSON-RPC response payload")
}

async fn make_test_state(port: u16) -> MaltordState {
    let storage = StorageClient::open_in_memory().await.unwrap();
    let registry = ProcessRegistry::new();
    let spawner = Arc::new(RegistryAgentSpawner::new(registry.clone()));
    let resolver = Arc::new(StaticCommandLaunchResolver::new("/bin/true", Vec::new()));
    let instance_id = DaemonInstanceId::new("daemon-mcp-test").unwrap();
    let domains = DomainServices::new(DomainServicesConfig::new(
        instance_id.clone(),
        storage,
        spawner,
        resolver,
    ));
    let pty_pool = PtyPool::new(PtyPoolOptions::default());
    let token_store = Arc::new(TokenStore::new(Some("primary-secret-token".to_owned())).unwrap());
    let origin_host_policy = Arc::new(
        OriginHostPolicy::for_bind("127.0.0.1", port, DaemonEnvMode::Test, vec![]).unwrap(),
    );
    MaltordState::new(
        instance_id,
        domains,
        pty_pool,
        registry,
        token_store,
        origin_host_policy,
        SystemCapabilities {
            acp_v1: true,
            mcp_streamable_http: true,
            pty: true,
            web_static: false,
        },
    )
}

async fn spawn_router(router: axum::Router) -> (u16, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    (port, server)
}

fn mcp_ping_body(id: u64, message: &str) -> String {
    serde_json::json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": "tools/call",
        "params": {
            "name": "ping",
            "arguments": { "message": message }
        }
    })
    .to_string()
}

async fn post_mcp(
    port: u16,
    path: &str,
    extra_headers: &[(&str, &str)],
    body: &str,
) -> RawHttpResponse {
    let mut headers = Vec::with_capacity(extra_headers.len() + 2);
    headers.extend_from_slice(extra_headers);
    headers.push(("Content-Type", "application/json"));
    headers.push(("Accept", "application/json, text/event-stream"));
    raw_http_request(port, "POST", path, &headers, Some(body)).await
}

#[tokio::test]
async fn mcp_enforces_bearer_origin_host_and_serves_ping_for_primary_and_session_tokens() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    assert_eq!(
        maltord::mcp::numeric_loopback_mcp_url(port),
        format!("http://127.0.0.1:{port}/mcp")
    );
    let state = make_test_state(port).await;
    let router = maltord::mcp::build_mcp_router(state.clone());
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    let ping_req = mcp_ping_body(1, "check");
    let host_hdr = format!("127.0.0.1:{port}");

    // Rejections table: missing bearer, query token, bad Origin, duplicate Host/Origin/Authorization.
    struct RejectionCase<'a> {
        label: &'a str,
        path: &'a str,
        headers: &'a [(&'a str, &'a str)],
        status: u16,
        code: ErrorCode,
    }
    let rejection_cases = [
        RejectionCase {
            label: "missing_bearer",
            path: "/mcp",
            headers: &[],
            status: 401,
            code: ErrorCode::Unauthorized,
        },
        RejectionCase {
            label: "query_token",
            path: "/mcp?token=primary-secret-token",
            headers: &[],
            status: 401,
            code: ErrorCode::Unauthorized,
        },
        RejectionCase {
            label: "bad_origin",
            path: "/mcp",
            headers: &[
                ("Origin", "https://evil.example"),
                ("Authorization", "Bearer primary-secret-token"),
            ],
            status: 403,
            code: ErrorCode::ForbiddenOrigin,
        },
        RejectionCase {
            label: "dup_host",
            path: "/mcp",
            headers: &[
                ("Host", &host_hdr),
                ("Host", "evil.example:9999"),
                ("Authorization", "Bearer primary-secret-token"),
            ],
            status: 403,
            code: ErrorCode::ForbiddenOrigin,
        },
        RejectionCase {
            label: "dup_origin",
            path: "/mcp",
            headers: &[
                ("Origin", "http://localhost:5173"),
                ("Origin", "https://evil.example"),
                ("Authorization", "Bearer primary-secret-token"),
            ],
            status: 403,
            code: ErrorCode::ForbiddenOrigin,
        },
        RejectionCase {
            label: "dup_authorization",
            path: "/mcp",
            headers: &[
                ("Authorization", "Bearer primary-secret-token"),
                ("Authorization", "Bearer wrong-token"),
            ],
            status: 401,
            code: ErrorCode::Unauthorized,
        },
    ];
    for case in rejection_cases {
        let resp = post_mcp(port, case.path, case.headers, &ping_req).await;
        assert_eq!(resp.status, case.status, "case={}", case.label);
        let env: DomainErrorEnvelope = serde_json::from_str(&resp.body).unwrap();
        assert_eq!(env.code, case.code, "case={}", case.label);
    }

    // Valid primary bearer token single-POST tools/call ping -> 200 with pong + daemonInstanceId
    let ok_primary = post_mcp(
        port,
        "/mcp",
        &[("Authorization", "Bearer primary-secret-token")],
        &ping_req,
    )
    .await;
    assert_eq!(ok_primary.status, 200, "body={}", ok_primary.body);
    let rpc = extract_jsonrpc_body(&ok_primary.body);
    let content_text = rpc["result"]["content"][0]["text"].as_str().unwrap();
    assert!(content_text.contains("pong: check"), "text={content_text}");
    assert!(
        content_text.contains("daemon-mcp-test"),
        "text={content_text}"
    );

    // Issued per-session MCP token succeeds, then fails with 401 after revocation
    let session_tok = state.token_store.issue_mcp_session_token("run-1");
    let session_auth = format!("Bearer {session_tok}");
    let ok_session = post_mcp(port, "/mcp", &[("Authorization", &session_auth)], &ping_req).await;
    assert_eq!(ok_session.status, 200, "body={}", ok_session.body);

    assert!(state.token_store.revoke_mcp_session_token("run-1"));
    let revoked = post_mcp(port, "/mcp", &[("Authorization", &session_auth)], &ping_req).await;
    assert_eq!(revoked.status, 401);

    server.abort();
}

#[tokio::test]
async fn mcp_stdio_bridge_roundtrips_handshake_and_preserves_u2028_while_rejecting_non_loopback() {
    // Non-loopback URLs must fail closed before opening any socket
    for bad_url in [
        "https://127.0.0.1:4310/mcp",
        "http://example.com:4310/mcp",
        "http://0.0.0.0:4310/mcp",
        "http://169.254.169.254:80/mcp",
        "ftp://127.0.0.1:4310/mcp",
    ] {
        let mut out = Vec::new();
        let err = maltord::mcp::bridge_mcp_streams(&b""[..], &mut out, bad_url, None)
            .await
            .expect_err(&format!("expected non-loopback rejection for {bad_url}"));
        assert!(
            !err.to_string().is_empty(),
            "error must explain rejection for {bad_url}"
        );
    }

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let state = make_test_state(port).await;
    let router = maltord::mcp::build_mcp_router(state);
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    let init_line = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"bridge-test","version":"0.1.0"}}}"#;
    let notif_line = r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#;
    let msg_with_u2028 = "hello\u{2028}world";
    let call_line = format!(
        r#"{{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{{"name":"ping","arguments":{{"message":"{msg_with_u2028}"}}}}}}"#
    );
    let input = format!("{init_line}\n{notif_line}\n{call_line}\n");

    let url = maltord::mcp::numeric_loopback_mcp_url(port);
    let mut output = Vec::new();
    tokio::time::timeout(
        Duration::from_secs(5),
        maltord::mcp::bridge_mcp_streams(
            input.as_bytes(),
            &mut output,
            &url,
            Some("primary-secret-token"),
        ),
    )
    .await
    .expect("bridge completes within timeout")
    .expect("bridge succeeds");

    let output_str = String::from_utf8(output).expect("utf-8 output");
    let lines: Vec<&str> = output_str.split('\n').filter(|l| !l.is_empty()).collect();
    assert_eq!(lines.len(), 2, "output={output_str:?}");

    let init_resp: serde_json::Value = serde_json::from_str(lines[0]).unwrap();
    assert_eq!(init_resp["id"], 1);
    assert_eq!(init_resp["result"]["serverInfo"]["name"], "maltord");

    let call_resp: serde_json::Value = serde_json::from_str(lines[1]).unwrap();
    assert_eq!(call_resp["id"], 2);
    let text = call_resp["result"]["content"][0]["text"].as_str().unwrap();
    assert!(
        text.contains(msg_with_u2028),
        "expected U+2028 preserved, got: {text:?}"
    );
    assert!(text.contains("daemon-mcp-test"), "got: {text:?}");

    server.abort();
}

#[tokio::test]
async fn web_static_serves_spa_and_assets_while_blocking_traversal_symlinks_and_reserved_prefixes()
{
    use maltord::WebServeOption;

    // Disabled -> Ok(None); non-existent root -> Err(InvalidRoot)
    assert!(
        maltord::web::build_web_router(&WebServeOption::Disabled)
            .unwrap()
            .is_none()
    );
    let missing_err = maltord::web::build_web_router(&WebServeOption::Directory(
        std::path::PathBuf::from("/nonexistent-maltor-web-dir-xyz-999"),
    ))
    .expect_err("missing web directory must fail closed at router build time");
    assert!(!missing_err.to_string().is_empty());

    let web_dir = tempfile::tempdir().unwrap();
    let outside_dir = tempfile::tempdir().unwrap();
    let secret_path = outside_dir.path().join("secret.txt");
    std::fs::write(&secret_path, "TOP_SECRET_OUTSIDE_ROOT").unwrap();

    std::fs::create_dir_all(web_dir.path().join("assets")).unwrap();
    std::fs::write(
        web_dir.path().join("index.html"),
        "<!doctype html><html><body>Maltor Workbench</body></html>",
    )
    .unwrap();
    std::fs::write(
        web_dir.path().join("assets").join("app.js"),
        "console.log('maltor-asset');",
    )
    .unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(&secret_path, web_dir.path().join("escape.txt")).unwrap();

    let web_router =
        maltord::web::build_web_router(&WebServeOption::Directory(web_dir.path().to_path_buf()))
            .unwrap()
            .expect("directory option must yield web router");

    let (port, server) = spawn_router(web_router).await;

    // SPA routes serve index.html with no-cache
    for spa_path in ["/", "/threads/t-1", "/projects/proj-1/settings"] {
        let resp = raw_http_request(port, "GET", spa_path, &[], None).await;
        assert_eq!(resp.status, 200, "path={spa_path} body={}", resp.body);
        assert!(resp.body.contains("Maltor Workbench"));
        assert_eq!(
            resp.headers.get("cache-control").map(String::as_str),
            Some("no-cache")
        );
        assert!(
            resp.headers
                .get("content-type")
                .is_some_and(|ct| ct.starts_with("text/html"))
        );
    }

    // HEAD / returns 200 with empty body
    let head_resp = raw_http_request(port, "HEAD", "/", &[], None).await;
    assert_eq!(head_resp.status, 200);
    assert!(head_resp.body.is_empty());

    // Hashed /assets/* serves JS with immutable cache header
    let asset = raw_http_request(port, "GET", "/assets/app.js", &[], None).await;
    assert_eq!(asset.status, 200);
    assert_eq!(asset.body, "console.log('maltor-asset');");
    assert_eq!(
        asset.headers.get("cache-control").map(String::as_str),
        Some("public, max-age=31536000, immutable")
    );
    assert!(
        asset
            .headers
            .get("content-type")
            .is_some_and(|ct| ct.contains("javascript"))
    );

    // Missing file with extension returns 404 JSON (not index.html)
    let missing_js = raw_http_request(port, "GET", "/missing.js", &[], None).await;
    assert_eq!(missing_js.status, 404);
    let env: DomainErrorEnvelope = serde_json::from_str(&missing_js.body).unwrap();
    assert_eq!(env.code, ErrorCode::NotFound);

    // Traversal, symlink escapes, and NTFS alternate data streams must be rejected
    let mut hostile_paths = vec![
        "/../../etc/passwd",
        "/%2e%2e/secret.txt",
        "/%252e%252e/secret.txt",
        "/assets/%2e%2e/%2e%2e/secret.txt",
        "/%5c..%5csecret.txt",
        "/index.html::$DATA",
        "/assets/app.js:Zone.Identifier",
        "/index.html%3a%3a$DATA",
    ];
    if cfg!(unix) {
        hostile_paths.push("/escape.txt");
    }
    for hostile in hostile_paths {
        let resp = raw_http_request(port, "GET", hostile, &[], None).await;
        assert_eq!(
            resp.status, 403,
            "expected 403 for hostile path {hostile}, got {} body={}",
            resp.status, resp.body
        );
        assert!(!resp.body.contains("TOP_SECRET_OUTSIDE_ROOT"));
        assert!(!resp.body.contains("Maltor Workbench"));
    }

    // Reserved prefixes (including empty/dot segments and mixed case) must NEVER return index.html
    for reserved in [
        "/api",
        "/api/unknown",
        "//api/v1/projects",
        "/./api/v1/projects",
        "/API/v1/projects",
        "/ws",
        "/ws/extra",
        "/WS",
        "/mcp",
        "/mcp/sub",
        "/./mcp",
        "/MCP/sub",
        "/healthz",
        "/HealthZ",
        "/readyz",
        "//./readyz",
    ] {
        let resp = raw_http_request(port, "GET", reserved, &[], None).await;
        assert_eq!(
            resp.status, 404,
            "expected 404 for reserved {reserved}, got {} body={}",
            resp.status, resp.body
        );
        let env: DomainErrorEnvelope = serde_json::from_str(&resp.body).unwrap();
        assert_eq!(env.code, ErrorCode::NotFound);
    }

    // Non-GET/HEAD method rejected
    let post_resp = raw_http_request(port, "POST", "/", &[], Some("{}")).await;
    assert_eq!(post_resp.status, 405);

    server.abort();
}

#[test]
fn cli_parses_start_and_mcp_bridge_grammars_and_rejects_invalid_inputs() {
    use maltord::WebServeOption;
    use maltord::cli::{CliCommand, parse_cli_args};
    use std::path::PathBuf;

    let cmd = parse_cli_args(["maltord", "--port", "0"]).unwrap();
    match cmd {
        CliCommand::Start(opts) => {
            assert_eq!(opts.launch.port, Some(0));
            assert_eq!(opts.launch.web, WebServeOption::Disabled);
        }
        other => panic!("expected Start, got {other:?}"),
    }

    let cmd = parse_cli_args([
        "maltord",
        "--host",
        "127.0.0.1",
        "--port",
        "0",
        "--data-dir",
        "/tmp/maltor-test",
        "--env",
        "test",
    ])
    .unwrap();
    match cmd {
        CliCommand::Start(opts) => {
            assert_eq!(opts.launch.host.as_deref(), Some("127.0.0.1"));
            assert_eq!(opts.launch.port, Some(0));
            assert_eq!(
                opts.launch.data_dir,
                Some(PathBuf::from("/tmp/maltor-test"))
            );
            assert_eq!(opts.launch.mode, Some(DaemonEnvMode::Test));
        }
        other => panic!("expected Start, got {other:?}"),
    }

    let web_cases = [
        (
            vec!["maltord", "start", "--web"],
            WebServeOption::EmbeddedOrDefault,
        ),
        (
            vec!["maltord", "start", "--web", "--port", "0"],
            WebServeOption::EmbeddedOrDefault,
        ),
        (
            vec!["maltord", "start", "--web", "/tmp/dist"],
            WebServeOption::Directory(PathBuf::from("/tmp/dist")),
        ),
        (
            vec!["maltord", "start", "--web=/tmp/dist"],
            WebServeOption::Directory(PathBuf::from("/tmp/dist")),
        ),
    ];
    for (argv, expected_web) in web_cases {
        let parsed = parse_cli_args(argv.clone()).unwrap_or_else(|e| {
            panic!("failed to parse {argv:?}: {e}");
        });
        match parsed {
            CliCommand::Start(opts) => assert_eq!(opts.launch.web, expected_web, "argv={argv:?}"),
            other => panic!("expected Start for {argv:?}, got {other:?}"),
        }
    }

    let bridge_cmd = parse_cli_args([
        "maltord",
        "mcp-bridge",
        "--url",
        "http://127.0.0.1:4310/mcp",
        "--token",
        "secret-1",
    ])
    .unwrap();
    match bridge_cmd {
        CliCommand::McpBridge { url, token } => {
            assert_eq!(url, "http://127.0.0.1:4310/mcp");
            assert_eq!(token.as_deref(), Some("secret-1"));
        }
        other => panic!("expected McpBridge, got {other:?}"),
    }

    // Invalid inputs must fail closed
    let invalid_argvs: [&[&str]; 4] = [
        &["maltord", "--env", "staging"],
        &["maltord", "start", "--port", "99999"],
        &[
            "maltord",
            "mcp-bridge",
            "--url",
            "http://evil.example:4310/mcp",
        ],
        &[
            "maltord",
            "mcp-bridge",
            "--url",
            "https://127.0.0.1:4310/mcp",
        ],
    ];
    for argv in invalid_argvs {
        assert!(
            parse_cli_args(argv.iter().copied()).is_err(),
            "expected error for {argv:?}"
        );
    }
}

#[tokio::test]
async fn start_maltord_writes_0600_runtime_json_enforces_lock_and_cleans_up_on_concurrent_stop() {
    use maltor_daemon_core::runtime::{RuntimeError, RuntimeMetadata};
    use maltord::WebServeOption;
    use maltord::cli::{MaltordError, MaltordLaunchOptions, start_maltord};
    use tokio::sync::Barrier;

    let data_dir = tempfile::tempdir().unwrap();
    let web_dir = tempfile::tempdir().unwrap();
    std::fs::write(
        web_dir.path().join("index.html"),
        "<!doctype html><html><body>Live Maltord</body></html>",
    )
    .unwrap();

    let daemon = Arc::new(
        start_maltord(MaltordLaunchOptions {
            mode: Some(DaemonEnvMode::Test),
            host: Some("127.0.0.1".to_owned()),
            port: Some(0),
            data_dir: Some(data_dir.path().to_path_buf()),
            extra_allowed_origins: vec!["http://localhost:5173".to_owned()],
            web: WebServeOption::Directory(web_dir.path().to_path_buf()),
            ..Default::default()
        })
        .await
        .expect("first start_maltord must succeed"),
    );

    let port = daemon.port();
    assert!(port > 0);
    let expected_mcp_url = format!("http://127.0.0.1:{port}/mcp");
    assert_eq!(daemon.mcp_url(), expected_mcp_url);
    assert!(daemon.state().is_ready());

    // Verify runtime.json exists with 0600 permissions and numeric loopback mcpUrl
    let runtime_json_path = data_dir.path().join("runtime.json");
    assert!(runtime_json_path.exists());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&runtime_json_path)
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o600);
    }
    let meta: RuntimeMetadata =
        serde_json::from_str(&std::fs::read_to_string(&runtime_json_path).unwrap()).unwrap();
    assert_eq!(meta.port, port);
    assert_eq!(meta.mcp_url, expected_mcp_url);
    assert_eq!(meta.daemon_instance_id, *daemon.daemon_instance_id());
    assert_eq!(meta.token, daemon.token());

    // OPTIONS /mcp preflight through composed router advertises accept & mcp-protocol-version
    let mcp_preflight = raw_http_request(
        port,
        "OPTIONS",
        "/mcp",
        &[
            ("Origin", "http://localhost:5173"),
            ("Access-Control-Request-Method", "POST"),
            (
                "Access-Control-Request-Headers",
                "authorization, content-type, accept, mcp-protocol-version",
            ),
        ],
        None,
    )
    .await;
    assert_eq!(mcp_preflight.status, 204);
    let allow_headers = mcp_preflight
        .headers
        .get("access-control-allow-headers")
        .map(String::as_str)
        .unwrap_or_default()
        .to_ascii_lowercase();
    assert!(
        allow_headers.contains("accept") && allow_headers.contains("mcp-protocol-version"),
        "OPTIONS /mcp allow-headers missing required MCP headers: {allow_headers}"
    );

    // Live /mcp ping and --web GET / work on the composed RunningMaltord
    let ping_req = mcp_ping_body(7, "live");
    let auth = format!("Bearer {}", daemon.token());
    let mcp_resp = post_mcp(port, "/mcp", &[("Authorization", &auth)], &ping_req).await;
    assert_eq!(mcp_resp.status, 200, "body={}", mcp_resp.body);
    let rpc = extract_jsonrpc_body(&mcp_resp.body);
    let text = rpc["result"]["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("pong: live"));
    assert!(text.contains(daemon.daemon_instance_id().as_str()));

    let web_resp = raw_http_request(port, "GET", "/", &[], None).await;
    assert_eq!(web_resp.status, 200);
    assert!(web_resp.body.contains("Live Maltord"));

    // Second start_maltord on same data_dir must fail closed with AlreadyRunning
    let dup_err = start_maltord(MaltordLaunchOptions {
        mode: Some(DaemonEnvMode::Test),
        host: Some("127.0.0.1".to_owned()),
        port: Some(0),
        data_dir: Some(data_dir.path().to_path_buf()),
        ..Default::default()
    })
    .await
    .expect_err("second start_maltord on same data_dir must be rejected");
    assert!(
        matches!(
            dup_err,
            MaltordError::Runtime(RuntimeError::AlreadyRunning { .. })
        ),
        "expected AlreadyRunning, got {dup_err:?}"
    );

    // Concurrent stop() calls must be idempotent and remove runtime.json + maltord.lock
    let barrier = Arc::new(Barrier::new(8));
    let mut stop_tasks = Vec::new();
    for _ in 0..8 {
        let d = Arc::clone(&daemon);
        let b = Arc::clone(&barrier);
        stop_tasks.push(tokio::spawn(async move {
            b.wait().await;
            d.stop().await
        }));
    }
    for task in stop_tasks {
        let report = task.await.unwrap();
        assert!(report.all_succeeded(), "shutdown errors: {report:?}");
    }

    assert!(!daemon.state().is_ready());
    assert!(!runtime_json_path.exists(), "runtime.json must be removed");
    assert!(
        !data_dir.path().join("maltord.lock").exists(),
        "maltord.lock must be removed"
    );
}

#[tokio::test]
async fn start_maltord_stop_completes_promptly_while_ws_client_is_actively_subscribed() {
    use futures::{SinkExt, StreamExt};
    use maltor_contract::events::ws::{WsChannel, WsClientFrame, WsServerControlFrame};
    use maltord::cli::{MaltordLaunchOptions, start_maltord};
    use tokio_tungstenite::tungstenite::Message as TungsteniteMessage;
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    use tokio_tungstenite::tungstenite::http::HeaderValue;

    let data_dir = tempfile::tempdir().unwrap();
    let daemon = start_maltord(MaltordLaunchOptions {
        mode: Some(DaemonEnvMode::Development),
        host: Some("127.0.0.1".to_owned()),
        port: Some(0),
        data_dir: Some(data_dir.path().to_path_buf()),
        ..Default::default()
    })
    .await
    .expect("start_maltord succeeds");

    let mut req = daemon.ws_url().into_client_request().unwrap();
    req.headers_mut().insert(
        "Authorization",
        HeaderValue::from_str(&format!("Bearer {}", daemon.token())).unwrap(),
    );
    let (mut ws, _) = tokio_tungstenite::connect_async(req)
        .await
        .expect("connect authenticated /ws");

    // Confirm AuthOk and subscribe to host.status so client stays actively registered.
    let auth_frame = ws.next().await.unwrap().unwrap();
    match auth_frame {
        TungsteniteMessage::Text(text) => {
            assert!(matches!(
                serde_json::from_str::<WsServerControlFrame>(&text).unwrap(),
                WsServerControlFrame::AuthOk { .. }
            ));
        }
        other => panic!("expected AuthOk text frame, got {other:?}"),
    }
    let sub_json = serde_json::to_string(&WsClientFrame::Subscribe {
        channel: WsChannel::HostStatus,
        last_seq: None,
        daemon_instance_id: Some(daemon.daemon_instance_id().clone()),
    })
    .unwrap();
    ws.send(TungsteniteMessage::Text(sub_json.into()))
        .await
        .unwrap();
    let replay_frame = ws.next().await.unwrap().unwrap();
    match replay_frame {
        TungsteniteMessage::Text(text) => {
            assert!(matches!(
                serde_json::from_str::<WsServerControlFrame>(&text).unwrap(),
                WsServerControlFrame::ReplayComplete { .. }
            ));
        }
        other => panic!("expected ReplayComplete text frame, got {other:?}"),
    }

    // Must complete strictly faster than HTTP_SHUTDOWN_GRACE (5s) without hanging on WsHub::drop.
    let report = tokio::time::timeout(Duration::from_secs(2), daemon.stop())
        .await
        .expect("daemon.stop() hung while an active WS client was connected");
    assert!(report.all_succeeded(), "shutdown errors: {report:?}");

    // Active WS client should observe a Close frame (or stream end) promptly.
    let closed = tokio::time::timeout(Duration::from_secs(2), async {
        while let Some(msg) = ws.next().await {
            if matches!(msg, Ok(TungsteniteMessage::Close(_)) | Err(_)) {
                return true;
            }
        }
        true
    })
    .await
    .expect("WS client did not observe shutdown close promptly");
    assert!(closed);
}
