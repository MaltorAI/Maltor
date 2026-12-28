//! Real-binary sidecar lifecycle integration tests for `maltord`.
//!
//! Covers failure classes (c), (d), and (e) plus loopback `--fallback-ephemeral-port` against the
//! compiled `maltord` executable (`CARGO_BIN_EXE_maltord`):
//! - Pre-closed stdin & open-then-closed stdin EOF cleanly stops daemon (`exit 0`) and cleans up
//!   `runtime.json` and `maltord.lock`.
//! - `--ready-stdout` emits exactly one parseable JSON line with zero `token` leakage while all
//!   `tracing` logs stay on `stderr`.
//! - Startup failures exit non-zero without emitting a false `maltord:ready` line and without
//!   leaving `maltord.lock` / `runtime.json` behind.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io::{BufRead, BufReader, Read};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, ExitStatus, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use maltor_daemon_core::runtime::RuntimeMetadata;
use serde_json::Value;

const MALTORD_BIN: &str = env!("CARGO_BIN_EXE_maltord");
const TEST_TIMEOUT: Duration = Duration::from_secs(10);

struct SidecarHarness {
    _data_dir: tempfile::TempDir,
    runtime_json_path: PathBuf,
    lock_path: PathBuf,
    child: Child,
    stdin: Option<ChildStdin>,
    stdout_rx: mpsc::Receiver<String>,
    stderr_handle: Option<thread::JoinHandle<String>>,
}

struct SidecarExit {
    status: ExitStatus,
    stderr: String,
    extra_stdout_line: Option<String>,
}

struct SidecarRunOutput {
    _data_dir: tempfile::TempDir,
    runtime_json_path: PathBuf,
    lock_path: PathBuf,
    status: ExitStatus,
    stdout: String,
    stderr: String,
}

impl SidecarHarness {
    fn spawn_piped(port: &str, extra_args: &[&str]) -> Self {
        let data_dir = tempfile::tempdir().unwrap();
        let runtime_json_path = data_dir.path().join("runtime.json");
        let lock_path = data_dir.path().join("maltord.lock");
        let mut args = build_start_args(data_dir.path(), port, extra_args);
        args.push("--parent-stdin-eof".to_owned());

        let mut child = spawn_maltord_cmd(&args, Stdio::piped());
        let stdin = child.stdin.take().expect("piped stdin");
        let stdout_rx = spawn_line_reader(child.stdout.take().unwrap());
        let stderr_handle = read_all_to_string(child.stderr.take().unwrap());

        Self {
            _data_dir: data_dir,
            runtime_json_path,
            lock_path,
            child,
            stdin: Some(stdin),
            stdout_rx,
            stderr_handle: Some(stderr_handle),
        }
    }

    fn run_to_exit(port: &str, extra_args: &[&str]) -> SidecarRunOutput {
        let data_dir = tempfile::tempdir().unwrap();
        let runtime_json_path = data_dir.path().join("runtime.json");
        let lock_path = data_dir.path().join("maltord.lock");
        let args = build_start_args(data_dir.path(), port, extra_args);

        let mut child = spawn_maltord_cmd(&args, Stdio::null());
        let stdout_handle = read_all_to_string(child.stdout.take().unwrap());
        let stderr_handle = read_all_to_string(child.stderr.take().unwrap());
        let status = wait_for_exit(&mut child, TEST_TIMEOUT);
        let stdout = stdout_handle.join().unwrap();
        let stderr = stderr_handle.join().unwrap();

        SidecarRunOutput {
            _data_dir: data_dir,
            runtime_json_path,
            lock_path,
            status,
            stdout,
            stderr,
        }
    }

    fn wait_ready(&self) -> (Value, RuntimeMetadata) {
        let ready_line = self
            .stdout_rx
            .recv_timeout(TEST_TIMEOUT)
            .expect("timed out waiting for maltord:ready on stdout");
        assert_ready_frame_and_no_token_leak(&ready_line, &self.runtime_json_path)
    }

    fn is_running(&mut self) -> bool {
        self.child.try_wait().unwrap().is_none()
    }

    fn close_stdin_and_wait(mut self) -> SidecarExit {
        drop(self.stdin.take());
        let status = wait_for_exit(&mut self.child, TEST_TIMEOUT);
        let stderr = self
            .stderr_handle
            .take()
            .expect("stderr join handle")
            .join()
            .unwrap();
        let extra_stdout_line = self.stdout_rx.recv_timeout(Duration::from_millis(200)).ok();
        SidecarExit {
            status,
            stderr,
            extra_stdout_line,
        }
    }
}

impl Drop for SidecarHarness {
    fn drop(&mut self) {
        if self.child.try_wait().ok().flatten().is_none() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
}

fn build_start_args(data_dir: &Path, port: &str, extra_args: &[&str]) -> Vec<String> {
    let mut args = vec![
        "start".to_owned(),
        "--env".to_owned(),
        "test".to_owned(),
        "--host".to_owned(),
        "127.0.0.1".to_owned(),
        "--port".to_owned(),
        port.to_owned(),
        "--data-dir".to_owned(),
        data_dir.to_str().unwrap().to_owned(),
        "--ready-stdout".to_owned(),
    ];
    args.extend(extra_args.iter().map(|arg| (*arg).to_owned()));
    args
}

fn spawn_maltord_cmd(args: &[String], stdin: Stdio) -> Child {
    Command::new(MALTORD_BIN)
        .args(args)
        .stdin(stdin)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn maltord binary")
}

fn wait_for_exit(child: &mut Child, timeout: Duration) -> ExitStatus {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(status) = child.try_wait().expect("poll maltord child status") {
            return status;
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            panic!("timed out waiting for maltord to exit after {timeout:?}");
        }
        thread::sleep(Duration::from_millis(25));
    }
}

fn spawn_line_reader(mut stdout: impl Read + Send + 'static) -> mpsc::Receiver<String> {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let reader = BufReader::new(&mut stdout);
        for line in reader.lines() {
            match line {
                Ok(text) => {
                    if tx.send(text).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });
    rx
}

fn read_all_to_string(mut reader: impl Read + Send + 'static) -> thread::JoinHandle<String> {
    thread::spawn(move || {
        let mut out = String::new();
        let _ = reader.read_to_string(&mut out);
        out
    })
}

fn assert_ready_frame_and_no_token_leak(
    line: &str,
    runtime_json_path: &Path,
) -> (Value, RuntimeMetadata) {
    let frame: Value =
        serde_json::from_str(line).unwrap_or_else(|e| panic!("invalid ready JSON {line:?}: {e}"));
    assert_eq!(frame["type"], "maltord:ready", "frame={frame}");
    assert_eq!(frame["host"], "127.0.0.1", "frame={frame}");
    let port = frame["port"].as_u64().expect("port must be numeric") as u16;
    assert!(port > 0, "port must be non-zero");
    assert_eq!(frame["baseUrl"], format!("http://127.0.0.1:{port}"));
    assert_eq!(frame["wsUrl"], format!("ws://127.0.0.1:{port}/ws"));
    assert_eq!(frame["mcpUrl"], format!("http://127.0.0.1:{port}/mcp"));
    assert!(
        frame["daemonInstanceId"]
            .as_str()
            .is_some_and(|s| !s.is_empty()),
        "daemonInstanceId must be non-empty"
    );
    assert_eq!(
        frame["runtimeFile"],
        runtime_json_path.to_string_lossy().as_ref()
    );
    assert!(
        frame.get("token").is_none(),
        "ready stdout frame MUST NOT contain a token field: {frame}"
    );

    let meta: RuntimeMetadata =
        serde_json::from_str(&std::fs::read_to_string(runtime_json_path).unwrap())
            .expect("runtime.json must be valid JSON once ready line is emitted");
    assert_eq!(meta.port, port);
    assert_eq!(meta.mcp_url, format!("http://127.0.0.1:{port}/mcp"));
    assert_eq!(
        meta.daemon_instance_id.as_str(),
        frame["daemonInstanceId"].as_str().unwrap()
    );
    assert!(
        !line.contains(&meta.token),
        "ready stdout line leaked bearer token"
    );

    (frame, meta)
}

#[test]
fn sidecar_ready_stdout_and_stdin_eof_stop_cleanly_without_leaking_token() {
    let mut harness = SidecarHarness::spawn_piped("0", &[]);
    let (_frame, meta) = harness.wait_ready();

    // Must remain alive while parent keeps stdin open; verify via brief deterministic poll loop.
    let alive_deadline = Instant::now() + Duration::from_millis(80);
    while Instant::now() < alive_deadline {
        assert!(
            harness.is_running(),
            "maltord exited before parent closed stdin"
        );
        thread::yield_now();
    }
    assert!(harness.runtime_json_path.exists());
    assert!(harness.lock_path.exists());

    let runtime_json_path = harness.runtime_json_path.clone();
    let lock_path = harness.lock_path.clone();
    let exit = harness.close_stdin_and_wait();

    assert!(
        exit.status.success(),
        "expected exit 0 on stdin EOF, got {:?}; stderr:\n{}",
        exit.status,
        exit.stderr
    );
    assert!(
        !exit.stderr.is_empty(),
        "expected tracing logs to be written to stderr"
    );
    assert!(
        !exit.stderr.contains(&meta.token),
        "stderr MUST NOT leak bearer token"
    );
    assert!(
        exit.extra_stdout_line.is_none(),
        "stdout MUST contain exactly one maltord:ready line, got extra: {:?}",
        exit.extra_stdout_line
    );
    assert!(
        !runtime_json_path.exists(),
        "runtime.json must be removed on stdin EOF shutdown"
    );
    assert!(
        !lock_path.exists(),
        "maltord.lock must be released on stdin EOF shutdown"
    );
}

#[test]
fn sidecar_pre_closed_stdin_exits_zero_and_cleans_up_runtime_files() {
    // Stdio::null() is immediately at EOF on all platforms.
    let run = SidecarHarness::run_to_exit("0", &["--parent-stdin-eof"]);

    assert!(
        run.status.success(),
        "expected exit 0 on pre-closed stdin, got {:?}; stdout={:?}; stderr={}",
        run.status,
        run.stdout,
        run.stderr
    );
    let lines: Vec<&str> = run.stdout.lines().collect();
    assert_eq!(
        lines.len(),
        1,
        "expected exactly one ready JSON line on stdout, got: {:?}",
        run.stdout
    );
    let frame: Value = serde_json::from_str(lines[0]).expect("parse ready JSON line");
    assert_eq!(frame["type"], "maltord:ready");
    assert!(frame.get("token").is_none());
    assert!(
        !run.runtime_json_path.exists(),
        "runtime.json must be cleaned up on pre-closed stdin"
    );
    assert!(
        !run.lock_path.exists(),
        "maltord.lock must be cleaned up on pre-closed stdin"
    );
}

#[test]
fn sidecar_fallback_ephemeral_port_handles_addr_in_use_and_cleans_up() {
    let blocker = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let occupied_port = blocker.local_addr().unwrap().port();
    let occupied_str = occupied_port.to_string();

    let harness = SidecarHarness::spawn_piped(&occupied_str, &["--fallback-ephemeral-port"]);
    let (frame, _meta) = harness.wait_ready();
    let actual_port = frame["port"].as_u64().unwrap() as u16;
    assert_ne!(
        actual_port, occupied_port,
        "fallback must choose a different port than occupied_port"
    );

    let runtime_json_path = harness.runtime_json_path.clone();
    let lock_path = harness.lock_path.clone();
    let exit = harness.close_stdin_and_wait();
    assert!(
        exit.status.success(),
        "expected exit 0, stderr:\n{}",
        exit.stderr
    );
    assert!(!runtime_json_path.exists());
    assert!(!lock_path.exists());
}

#[test]
fn sidecar_startup_failure_emits_no_ready_line_and_leaves_no_lock_or_runtime_json() {
    let blocker = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let occupied_port = blocker.local_addr().unwrap().port().to_string();

    for (label, port, extra_args) in [
        (
            "AddrInUse without fallback",
            occupied_port.as_str(),
            &[][..],
        ),
        (
            "invalid origin policy",
            "0",
            &["--allowed-origin", "tauri://localhost"][..],
        ),
    ] {
        let run = SidecarHarness::run_to_exit(port, extra_args);
        assert!(
            !run.status.success(),
            "expected non-zero exit on {label}; stderr:\n{}",
            run.stderr
        );
        assert!(
            run.stdout.is_empty(),
            "must not emit maltord:ready on {label}; stdout={:?}",
            run.stdout
        );
        assert!(!run.runtime_json_path.exists());
        assert!(!run.lock_path.exists());
    }
}
