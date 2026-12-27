#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use maltor_contract::ids::DaemonInstanceId;
use maltor_contract::rpc::system::{SystemHealthOutput, SystemInfoOutput};
use maltor_daemon_core::runtime::{DaemonEnvMode, DaemonLock, RuntimeMetadata};
use maltor_daemon_core::transport::host::{
    LocalDaemonAttachOptions, MaltordError, MaltordLaunchOptions, ManagedDaemonOwnership,
    RunningMaltord, attach_or_start_local_daemon, probe_external_daemon, start_maltord,
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Barrier;

fn test_launch_options(data_dir: &Path, port: u16) -> MaltordLaunchOptions {
    MaltordLaunchOptions {
        mode: Some(DaemonEnvMode::Test),
        host: Some("127.0.0.1".to_owned()),
        port: Some(port),
        data_dir: Some(data_dir.to_path_buf()),
        ..Default::default()
    }
}

fn test_attach_options(
    data_dir: &Path,
    port: u16,
    probe_timeout: Duration,
    allow_ephemeral_port_fallback: bool,
    runtime_file_override: Option<PathBuf>,
) -> LocalDaemonAttachOptions {
    LocalDaemonAttachOptions {
        runtime_file_override,
        launch: test_launch_options(data_dir, port),
        probe_timeout,
        allow_ephemeral_port_fallback,
    }
}

async fn start_test_daemon(data_dir: &Path) -> RunningMaltord {
    start_maltord(test_launch_options(data_dir, 0))
        .await
        .expect("start test maltord")
}

fn runtime_meta_json(host: &str, port: u16, id: &DaemonInstanceId, token: &str) -> String {
    serde_json::to_string(&RuntimeMetadata::new(
        std::process::id(),
        host.to_owned(),
        port,
        id.clone(),
        token.to_owned(),
        "2026-12-26T00:00:00.000Z".to_owned(),
    ))
    .unwrap()
}

struct SimpleHttpResponse {
    status: u16,
    body: String,
}

fn parse_loopback_base_url(base_url: &str) -> (String, u16) {
    let rest = base_url
        .strip_prefix("http://")
        .expect("expected http:// loopback base URL");
    if let Some(ipv6_rest) = rest.strip_prefix("[::1]:") {
        let port: u16 = ipv6_rest.parse().expect("valid IPv6 loopback port");
        ("::1".to_owned(), port)
    } else {
        let (host, port_str) = rest.rsplit_once(':').expect("host:port");
        let port: u16 = port_str.parse().expect("valid IPv4 loopback port");
        (host.to_owned(), port)
    }
}

async fn http_get(base_url: &str, path: &str, bearer_token: Option<&str>) -> SimpleHttpResponse {
    let (host, port) = parse_loopback_base_url(base_url);
    let host_hdr = if host == "::1" {
        format!("[::1]:{port}")
    } else {
        format!("{host}:{port}")
    };
    let mut stream = TcpStream::connect((host.as_str(), port))
        .await
        .expect("connect to loopback daemon");

    let mut req = format!("GET {path} HTTP/1.1\r\nHost: {host_hdr}\r\nConnection: close\r\n");
    if let Some(token) = bearer_token {
        req.push_str(&format!("Authorization: Bearer {token}\r\n"));
    }
    req.push_str("\r\n");

    stream.write_all(req.as_bytes()).await.unwrap();
    stream.flush().await.unwrap();

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).await.unwrap();
    let text = String::from_utf8(raw).expect("valid utf-8 HTTP response");
    let (head, body) = text
        .split_once("\r\n\r\n")
        .expect("HTTP response header delimiter");
    let status: u16 = head
        .lines()
        .next()
        .expect("HTTP status line")
        .split_whitespace()
        .nth(1)
        .expect("HTTP status code")
        .parse()
        .expect("numeric status code");

    SimpleHttpResponse {
        status,
        body: body.to_owned(),
    }
}

#[tokio::test]
async fn attaches_to_live_external_daemon_and_stop_leaves_external_alive() {
    let data_dir = tempfile::tempdir().unwrap();
    let external = start_test_daemon(data_dir.path()).await;
    let expected_base_url = format!("http://127.0.0.1:{}", external.port());

    let managed = attach_or_start_local_daemon(test_attach_options(
        data_dir.path(),
        0,
        Duration::from_secs(2),
        true,
        None,
    ))
    .await
    .expect("must attach to live external daemon");

    assert_eq!(
        managed.ownership(),
        ManagedDaemonOwnership::AttachedExternal
    );
    assert_eq!(managed.credentials().base_url, expected_base_url);
    assert_eq!(managed.credentials().token, external.token());
    assert_eq!(
        managed.credentials().daemon_instance_id.as_ref(),
        Some(external.daemon_instance_id())
    );

    // Calling stop() on an attached handle MUST be an idempotent no-op leaving external alive.
    managed.stop().await.expect("first attached stop is no-op");
    managed.stop().await.expect("second attached stop is no-op");
    assert!(
        external.runtime_json_path().exists(),
        "attached stop must never delete external runtime.json"
    );

    let health = http_get(&expected_base_url, "/healthz", None).await;
    assert_eq!(health.status, 200);
    assert!(
        serde_json::from_str::<SystemHealthOutput>(&health.body)
            .unwrap()
            .ok
    );

    // A runtime_file_override with host="localhost" must normalize base_url to numeric 127.0.0.1.
    let override_dir = tempfile::tempdir().unwrap();
    let override_file = override_dir.path().join("dev-runtime.json");
    std::fs::write(
        &override_file,
        runtime_meta_json(
            "localhost",
            external.port(),
            external.daemon_instance_id(),
            external.token(),
        ),
    )
    .unwrap();

    let attached_via_override = attach_or_start_local_daemon(test_attach_options(
        override_dir.path(),
        0,
        Duration::from_secs(2),
        true,
        Some(override_file),
    ))
    .await
    .expect("must attach via runtime_file_override");
    assert_eq!(
        attached_via_override.ownership(),
        ManagedDaemonOwnership::AttachedExternal
    );
    assert_eq!(
        attached_via_override.credentials().base_url,
        expected_base_url
    );

    let report = external.stop().await;
    assert!(report.all_succeeded());
}

#[tokio::test]
async fn fails_closed_on_hostile_or_unresponsive_runtime_json_and_boots_embedded_daemon() {
    // Live external daemon used as target for wrong-token / mismatched-id / non-loopback cases.
    let ext_dir = tempfile::tempdir().unwrap();
    let external = start_test_daemon(ext_dir.path()).await;

    // Hung TCP listener that accepts sockets and never writes any bytes (triggers probe_timeout).
    let hung_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let hung_port = hung_listener.local_addr().unwrap().port();
    let hung_task = tokio::spawn(async move {
        let mut held_sockets = Vec::new();
        while let Ok((socket, _)) = hung_listener.accept().await {
            held_sockets.push(socket);
        }
    });

    let mismatched_id = DaemonInstanceId::new("daemon-mismatched-other").unwrap();
    let cases = [
        ("corrupt_json", "{not-valid-json".to_owned()),
        (
            "wrong_token",
            runtime_meta_json(
                "127.0.0.1",
                external.port(),
                external.daemon_instance_id(),
                "wrong-bearer-token",
            ),
        ),
        (
            "mismatched_instance_id",
            runtime_meta_json(
                "127.0.0.1",
                external.port(),
                &mismatched_id,
                external.token(),
            ),
        ),
        (
            "non_loopback_host",
            runtime_meta_json(
                "192.168.1.5",
                external.port(),
                external.daemon_instance_id(),
                external.token(),
            ),
        ),
        (
            "hung_tcp_socket_timeout",
            runtime_meta_json(
                "127.0.0.1",
                hung_port,
                external.daemon_instance_id(),
                external.token(),
            ),
        ),
    ];

    let probe_timeout = Duration::from_millis(150);
    for (label, raw_runtime_json) in cases {
        let data_dir = tempfile::tempdir().unwrap();
        let runtime_path = data_dir.path().join("runtime.json");
        std::fs::write(&runtime_path, raw_runtime_json).unwrap();

        assert!(
            probe_external_daemon(&runtime_path, probe_timeout)
                .await
                .is_none(),
            "case={label}: probe must fail closed"
        );

        let managed = attach_or_start_local_daemon(test_attach_options(
            data_dir.path(),
            0,
            probe_timeout,
            true,
            None,
        ))
        .await
        .unwrap_or_else(|err| panic!("case={label}: fallback embedded start failed: {err}"));

        assert_eq!(
            managed.ownership(),
            ManagedDaemonOwnership::EmbeddedInProcess,
            "case={label}: must boot embedded daemon"
        );
        let creds = managed.credentials();
        let info_resp = http_get(&creds.base_url, "/api/v1/system/info", Some(&creds.token)).await;
        assert_eq!(info_resp.status, 200, "case={label}");
        let info: SystemInfoOutput = serde_json::from_str(&info_resp.body).unwrap();
        assert_eq!(
            Some(info.daemon_instance_id),
            creds.daemon_instance_id,
            "case={label}"
        );

        managed
            .stop()
            .await
            .unwrap_or_else(|err| panic!("case={label}: stop failed: {err}"));
    }

    hung_task.abort();
    assert!(external.stop().await.all_succeeded());
}

#[tokio::test]
async fn falls_back_to_ephemeral_port_on_addr_in_use_when_enabled() {
    let occupier = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let occupied_port = occupier.local_addr().unwrap().port();

    // When fallback is disabled, AddrInUse must surface cleanly.
    let disabled_dir = tempfile::tempdir().unwrap();
    let err = attach_or_start_local_daemon(test_attach_options(
        disabled_dir.path(),
        occupied_port,
        Duration::from_millis(200),
        false,
        None,
    ))
    .await
    .expect_err("AddrInUse must fail when ephemeral port fallback is disabled");
    assert!(
        matches!(err, MaltordError::Io(ref io) if io.kind() == std::io::ErrorKind::AddrInUse),
        "expected AddrInUse, got {err:?}"
    );

    // When fallback is enabled, retries once on ephemeral port 0 and serves /api/v1/system/info.
    let fallback_dir = tempfile::tempdir().unwrap();
    let managed = attach_or_start_local_daemon(test_attach_options(
        fallback_dir.path(),
        occupied_port,
        Duration::from_millis(200),
        true,
        None,
    ))
    .await
    .expect("must fall back to ephemeral port on AddrInUse");

    assert_eq!(
        managed.ownership(),
        ManagedDaemonOwnership::EmbeddedInProcess
    );
    let (_host, actual_port) = parse_loopback_base_url(&managed.credentials().base_url);
    assert_ne!(actual_port, occupied_port);
    assert!(actual_port > 0);

    let info_resp = http_get(
        &managed.credentials().base_url,
        "/api/v1/system/info",
        Some(&managed.credentials().token),
    )
    .await;
    assert_eq!(info_resp.status, 200);
    let info: SystemInfoOutput = serde_json::from_str(&info_resp.body).unwrap();
    assert_eq!(
        Some(info.daemon_instance_id),
        managed.credentials().daemon_instance_id
    );

    managed.stop().await.expect("clean embedded stop");
    drop(occupier);
}

#[tokio::test]
async fn embedded_stop_is_idempotent_releases_lock_and_removes_owned_runtime_json() {
    let data_dir = tempfile::tempdir().unwrap();
    let runtime_json_path = data_dir.path().join("runtime.json");
    let lock_path = data_dir.path().join("maltord.lock");

    let managed = Arc::new(
        attach_or_start_local_daemon(test_attach_options(
            data_dir.path(),
            0,
            Duration::from_millis(200),
            true,
            None,
        ))
        .await
        .expect("embedded boot must succeed"),
    );

    assert_eq!(
        managed.ownership(),
        ManagedDaemonOwnership::EmbeddedInProcess
    );
    assert!(runtime_json_path.exists());
    assert!(lock_path.exists());

    let barrier = Arc::new(Barrier::new(8));
    let mut tasks = Vec::new();
    for _ in 0..8 {
        let m = Arc::clone(&managed);
        let b = Arc::clone(&barrier);
        tasks.push(tokio::spawn(async move {
            b.wait().await;
            m.stop().await
        }));
    }
    for task in tasks {
        task.await.unwrap().expect("concurrent stop must succeed");
    }
    managed
        .stop()
        .await
        .expect("subsequent sequential stop must remain idempotent");

    assert!(!runtime_json_path.exists(), "runtime.json must be removed");
    assert!(!lock_path.exists(), "maltord.lock must be removed");

    // Lock must be immediately re-acquirable by a fresh instance.
    let next_id = DaemonInstanceId::new("daemon-after-cleanup").unwrap();
    let fresh_lock = DaemonLock::acquire(&lock_path, next_id)
        .await
        .expect("lock must be released after embedded stop");
    assert!(fresh_lock.release().await.unwrap());
}

#[tokio::test]
async fn reprobes_data_dir_runtime_json_when_start_hits_already_running_race() {
    let data_dir = tempfile::tempdir().unwrap();
    let external = start_test_daemon(data_dir.path()).await;

    // Point initial runtime_file_override at a nonexistent file so initial probe misses, forcing
    // start_maltord to hit RuntimeError::AlreadyRunning and triggering the single re-probe of
    // `<resolved_data_dir>/runtime.json`.
    let missing_override = data_dir.path().join("nonexistent-override.json");
    let managed = attach_or_start_local_daemon(test_attach_options(
        data_dir.path(),
        0,
        Duration::from_secs(2),
        true,
        Some(missing_override),
    ))
    .await
    .expect("must attach via AlreadyRunning re-probe");

    assert_eq!(
        managed.ownership(),
        ManagedDaemonOwnership::AttachedExternal
    );
    assert_eq!(managed.credentials().token, external.token());
    assert_eq!(
        managed.credentials().daemon_instance_id.as_ref(),
        Some(external.daemon_instance_id())
    );

    managed.stop().await.expect("attached stop is no-op");
    assert!(external.stop().await.all_succeeded());
}
