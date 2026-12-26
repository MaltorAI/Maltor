//! Real-subprocess ACP v1 conformance & 5-class failure-mode test suite.
//!
//! Spawns `node packages/agents/test/conformance/fake-acp-agent.mjs` and adversarial
//! Node fixtures through an injected `ProcessSpawner` (`shell: false`).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::future::BoxFuture;
use maltor_agents::{
    AcpV1Driver, AcpV1DriverConfig, AgentCapabilities, AgentDriver, AgentError, AgentInfo,
    AgentSpawnSpec, AgyDialectConfig, BoxedAsyncRead, BoxedAsyncWrite, CanonicalAgentEvent,
    CanonicalAgentEventPayload, CreateAgentSessionOptions, MAX_RAW_OUTPUT_BYTES,
    PermissionDecision, ProcessExitStatus, ProcessSpawner, STDERR_TAIL_MAX_BYTES, SpawnRequest,
    SpawnedChild, SpawnedProcess, WireDirection,
};
use tokio::process::Command;
use tokio::sync::{oneshot, watch};

const TEST_INSTANCE_ID: &str = "00000000-0000-4000-8000-0000000000a1";

fn fake_acp_agent_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/agents/test/conformance/fake-acp-agent.mjs")
}

/// Real `tokio::process` spawner (`shell: false`, `env_clear()` + sanitized env) for tests.
#[derive(Default)]
struct TokioTestSpawner {
    live_children: Arc<AtomicUsize>,
}

struct TokioSpawnedProcess {
    pid: Option<u32>,
    exit_rx: watch::Receiver<Option<ProcessExitStatus>>,
    kill_tx: Mutex<Option<oneshot::Sender<Duration>>>,
}

impl SpawnedProcess for TokioSpawnedProcess {
    fn pid(&self) -> Option<u32> {
        self.pid
    }

    fn wait(&self) -> BoxFuture<'_, Result<ProcessExitStatus, AgentError>> {
        let mut rx = self.exit_rx.clone();
        Box::pin(async move {
            loop {
                if let Some(status) = *rx.borrow() {
                    return Ok(status);
                }
                if rx.changed().await.is_err() {
                    return Ok(ProcessExitStatus {
                        code: None,
                        success: false,
                    });
                }
            }
        })
    }

    fn kill(&self, grace: Duration) -> BoxFuture<'_, Result<(), AgentError>> {
        let tx = self.kill_tx.lock().ok().and_then(|mut g| g.take());
        if let Some(tx) = tx {
            let _ = tx.send(grace);
        }
        let mut rx = self.exit_rx.clone();
        Box::pin(async move {
            loop {
                if rx.borrow().is_some() {
                    return Ok(());
                }
                if rx.changed().await.is_err() {
                    return Ok(());
                }
            }
        })
    }
}

impl ProcessSpawner for TokioTestSpawner {
    fn spawn(&self, request: SpawnRequest) -> BoxFuture<'_, Result<SpawnedChild, AgentError>> {
        Box::pin(async move {
            let mut cmd = Command::new(&request.command);
            cmd.args(&request.args)
                .env_clear()
                .envs(&request.env)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .kill_on_drop(true);
            if let Some(cwd) = &request.cwd {
                cmd.current_dir(cwd);
            }

            let mut child = cmd
                .spawn()
                .map_err(|e| AgentError::ProcessSpawnFailed(e.to_string()))?;
            let pid = child.id();
            let stdin = child
                .stdin
                .take()
                .map(|s| Box::pin(s) as BoxedAsyncWrite)
                .ok_or_else(|| AgentError::ProcessSpawnFailed("missing stdin".to_owned()))?;
            let stdout = child
                .stdout
                .take()
                .map(|s| Box::pin(s) as BoxedAsyncRead)
                .ok_or_else(|| AgentError::ProcessSpawnFailed("missing stdout".to_owned()))?;
            let stderr = child
                .stderr
                .take()
                .map(|s| Box::pin(s) as BoxedAsyncRead)
                .ok_or_else(|| AgentError::ProcessSpawnFailed("missing stderr".to_owned()))?;

            let (exit_tx, exit_rx) = watch::channel(None);
            let (kill_tx, kill_rx) = oneshot::channel::<Duration>();
            let live_children = Arc::clone(&self.live_children);
            live_children.fetch_add(1, Ordering::AcqRel);

            tokio::spawn(async move {
                let final_status = tokio::select! {
                    status = child.wait() => status.ok(),
                    grace = kill_rx => {
                        let _ = grace;
                        let _ = child.start_kill();
                        child.wait().await.ok()
                    }
                };
                live_children.fetch_sub(1, Ordering::AcqRel);
                let mapped = match final_status {
                    Some(st) => ProcessExitStatus {
                        code: st.code(),
                        success: st.success(),
                    },
                    None => ProcessExitStatus {
                        code: None,
                        success: false,
                    },
                };
                let _ = exit_tx.send(Some(mapped));
            });

            Ok(SpawnedChild {
                process: Arc::new(TokioSpawnedProcess {
                    pid,
                    exit_rx,
                    kill_tx: Mutex::new(Some(kill_tx)),
                }),
                stdin,
                stdout,
                stderr,
            })
        })
    }
}

fn make_driver(max_line_bytes: usize) -> (AcpV1Driver, Arc<AtomicUsize>) {
    let spawner = Arc::new(TokioTestSpawner::default());
    let live = Arc::clone(&spawner.live_children);
    let mut cfg = AcpV1DriverConfig::new(TEST_INSTANCE_ID, spawner);
    cfg.max_line_bytes = max_line_bytes;
    (AcpV1Driver::new(cfg), live)
}

fn collect_text_deltas(events: &[CanonicalAgentEvent], run_id: Option<&str>) -> String {
    events
        .iter()
        .filter(|e| run_id.is_none_or(|id| e.run_id == id))
        .filter_map(|e| match &e.payload {
            CanonicalAgentEventPayload::TextDelta { text, .. } => Some(text.as_str()),
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn fake_acp_happy_path_capabilities_streaming_seq_permission_and_cancel() {
    let data_dir = tempfile::tempdir().expect("tempdir");
    let (driver, live_children) = make_driver(maltor_agents::DEFAULT_MAX_LINE_BYTES);

    let wire_lines: Arc<Mutex<Vec<(WireDirection, String)>>> = Arc::new(Mutex::new(Vec::new()));
    let wire_lines_cb = Arc::clone(&wire_lines);
    let perm_tool_call_id: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    let perm_cb_id = Arc::clone(&perm_tool_call_id);

    let spec = AgentSpawnSpec {
        command: "node".to_owned(),
        args: vec![fake_acp_agent_path().to_string_lossy().into_owned()],
        dynamic_secrets: vec!["dyn-wire-secret-777".to_owned()],
        on_permission_request: Some(Arc::new(move |req| {
            let perm_cb_id = Arc::clone(&perm_cb_id);
            Box::pin(async move {
                *perm_cb_id.lock().expect("lock") = Some(req.tool_call_id);
                Ok(PermissionDecision::Selected {
                    option_id: "allow_once".to_owned(),
                })
            })
        })),
        on_wire_trace: Some(Arc::new(move |dir, line| {
            wire_lines_cb
                .lock()
                .expect("lock")
                .push((dir, line.to_owned()));
        })),
        ..AgentSpawnSpec::default()
    };

    let conn = driver.connect(spec).await.expect("connect fake-acp-agent");
    assert_eq!(conn.protocol_version(), 1);
    assert!(conn.pid().is_some());
    assert_eq!(
        conn.agent_info(),
        Some(&AgentInfo {
            name: "fake-acp-agent".to_owned(),
            version: "1.0.0".to_owned(),
        })
    );
    assert_eq!(
        *conn.capabilities(),
        AgentCapabilities {
            load_session: true,
            resume_session: true,
            list_sessions: true,
            fork_session: false,
            close_session: false,
            image_input: true,
            audio_input: false,
            embedded_context: true,
            mcp_http: true,
            mcp_sse: false,
            system_prompt: true,
        }
    );

    // Verify outgoing initialize disables fs/* and terminal/* capabilities.
    {
        let traces = wire_lines.lock().expect("lock");
        let init_line = traces
            .iter()
            .find(|(d, l)| *d == WireDirection::Outgoing && l.contains("\"initialize\""))
            .map(|(_, l)| l.clone())
            .expect("initialize wire trace present");
        let parsed: serde_json::Value = serde_json::from_str(&init_line).expect("valid json");
        let cc = &parsed["params"]["clientCapabilities"];
        assert_ne!(cc["terminal"], serde_json::Value::Bool(true));
        assert_ne!(cc["fs"]["readTextFile"], serde_json::Value::Bool(true));
        assert_ne!(cc["fs"]["writeTextFile"], serde_json::Value::Bool(true));
    }

    let session = conn
        .create_session(CreateAgentSessionOptions {
            cwd: data_dir.path().to_path_buf(),
            ..CreateAgentSessionOptions::default()
        })
        .await
        .expect("create session");

    let events: Arc<Mutex<Vec<CanonicalAgentEvent>>> = Arc::new(Mutex::new(Vec::new()));
    let events_cb = Arc::clone(&events);
    let _sub = session.on_event(Arc::new(move |ev| {
        events_cb.lock().expect("lock").push(ev);
    }));

    // 1. Streaming turn: thought_delta + tool_update + text_delta + usage_patch + turn_finished
    let turn = session
        .start_turn(
            "ping-acp Bearer wire-bearer-tok999 dyn-wire-secret-777".to_owned(),
            None,
        )
        .expect("start turn");
    let turn_res = turn.done.await.expect("turn completes");
    assert_eq!(turn_res.stop_reason, "end_turn");

    {
        let captured = events.lock().expect("lock");
        let seqs: Vec<u64> = captured.iter().map(|e| e.seq).collect();
        let expected: Vec<u64> = (1..=captured.len() as u64).collect();
        assert_eq!(seqs, expected);

        let joined_text = collect_text_deltas(&captured, None);
        assert_eq!(
            joined_text,
            "Hello echo:ping-acp Bearer wire-bearer-tok999 dyn-wire-secret-777"
        );
        // Verify wire trace redacted secrets on BOTH outgoing and incoming frames.
        let traces = wire_lines.lock().expect("lock");
        assert!(
            traces
                .iter()
                .all(|(_, l)| !l.contains("wire-bearer-tok999")
                    && !l.contains("dyn-wire-secret-777")),
            "wire trace leaked secrets"
        );
        assert!(
            captured
                .iter()
                .any(|e| matches!(e.payload, CanonicalAgentEventPayload::ThoughtDelta { .. }))
        );
        assert!(
            captured
                .iter()
                .any(|e| matches!(e.payload, CanonicalAgentEventPayload::ToolUpdate { .. }))
        );
        assert!(captured.iter().any(|e| matches!(
            e.payload,
            CanonicalAgentEventPayload::UsagePatch {
                used: Some(42),
                size: Some(8192),
                ..
            }
        )));
        assert!(captured.iter().any(|e| matches!(
            &e.payload,
            CanonicalAgentEventPayload::TurnFinished { stop_reason } if stop_reason == "end_turn"
        )));
    }

    // 2. Permission round-trip
    let perm_turn = session
        .start_turn("NEED_PERMISSION".to_owned(), None)
        .expect("start permission turn");
    let perm_run_id = perm_turn.run_id.clone();
    let perm_res = perm_turn.done.await.expect("permission turn completes");
    assert_eq!(perm_res.stop_reason, "end_turn");
    assert_eq!(
        perm_tool_call_id.lock().expect("lock").as_deref(),
        Some("tc-perm-1")
    );
    {
        let captured = events.lock().expect("lock");
        assert!(
            collect_text_deltas(&captured, Some(&perm_run_id))
                .contains("permission:selected:allow_once")
        );
    }

    // 3. Single-flight SessionBusy + CANCEL_ME + idempotent cancel/close
    let cancel_turn = session
        .start_turn("CANCEL_ME".to_owned(), None)
        .expect("start cancel turn");
    let cancel_run_id = cancel_turn.run_id.clone();

    // Wait for first streamed chunk so we know turn is actively executing.
    tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            let started = events.lock().expect("lock").iter().any(|e| {
                e.run_id == cancel_run_id
                    && matches!(e.payload, CanonicalAgentEventPayload::TextDelta { .. })
            });
            if started {
                break;
            }
            tokio::time::sleep(Duration::from_millis(15)).await;
        }
    })
    .await
    .expect("received starting chunk");

    // Concurrent start_turn must fail with SessionBusy.
    let busy_err = session
        .start_turn("concurrent".to_owned(), None)
        .err()
        .expect("concurrent start_turn must return SessionBusy");
    assert!(matches!(busy_err, AgentError::SessionBusy { .. }));

    // Cancel twice to verify idempotency.
    session.cancel_turn().await.expect("cancel turn 1");
    session.cancel_turn().await.expect("cancel turn 2");
    let cancel_res = cancel_turn.done.await.expect("cancel turn settles");
    assert_eq!(cancel_res.stop_reason, "cancelled");

    // Verify stderr startup message captured cleanly.
    assert!(conn.stderr_tail().contains("fake-acp-agent starting"));

    // Idempotent close + resource cleanup.
    conn.close(Some(Duration::from_millis(500)))
        .await
        .expect("close 1");
    conn.close(Some(Duration::from_millis(500)))
        .await
        .expect("close 2");
    assert_eq!(
        live_children.load(Ordering::Acquire),
        0,
        "child process must be reaped on close"
    );

    // Calling start_turn on a closed connection returns Closed.
    assert!(matches!(
        session.start_turn("after-close".to_owned(), None),
        Err(AgentError::Closed)
    ));
}

#[tokio::test]
async fn permission_fails_closed_when_handler_missing_or_errors() {
    let data_dir = tempfile::tempdir().expect("tempdir");
    let (driver, live_children) = make_driver(maltor_agents::DEFAULT_MAX_LINE_BYTES);

    let cases: [(&str, Option<maltor_agents::PermissionRequestHandler>); 2] = [
        ("missing handler", None),
        (
            "handler returns Err",
            Some(Arc::new(|_req| {
                Box::pin(async { Err(AgentError::InvalidConfig("handler boom".to_owned())) })
            })),
        ),
    ];

    for (name, on_permission_request) in cases {
        let conn = driver
            .connect(AgentSpawnSpec {
                command: "node".to_owned(),
                args: vec![fake_acp_agent_path().to_string_lossy().into_owned()],
                on_permission_request,
                ..AgentSpawnSpec::default()
            })
            .await
            .expect("connect");
        let session = conn
            .create_session(CreateAgentSessionOptions {
                cwd: data_dir.path().to_path_buf(),
                ..CreateAgentSessionOptions::default()
            })
            .await
            .expect("session");
        let events: Arc<Mutex<Vec<CanonicalAgentEvent>>> = Arc::new(Mutex::new(Vec::new()));
        let events_cb = Arc::clone(&events);
        let _sub = session.on_event(Arc::new(move |ev| {
            events_cb.lock().expect("lock").push(ev);
        }));
        let res = session
            .start_turn("NEED_PERMISSION".to_owned(), None)
            .expect("start")
            .done
            .await
            .expect("turn settles");
        assert_eq!(res.stop_reason, "end_turn", "case `{name}`");
        assert!(
            collect_text_deltas(&events.lock().expect("lock"), None)
                .contains("permission:cancelled"),
            "case `{name}` must fail closed as permission:cancelled"
        );
        conn.close(None).await.expect("close");
    }
    assert_eq!(live_children.load(Ordering::Acquire), 0);

    // Invalid agy dialect config fails closed before spawning any process.
    let invalid_err = driver
        .connect(AgentSpawnSpec {
            command: "node".to_owned(),
            args: vec![fake_acp_agent_path().to_string_lossy().into_owned()],
            agy_dialect: Some(AgyDialectConfig {
                gemini_dir: Some("relative/invalid".to_owned()),
                ..AgyDialectConfig::default()
            }),
            ..AgentSpawnSpec::default()
        })
        .await
        .err()
        .expect("invalid agy config must fail closed");
    assert!(matches!(invalid_err, AgentError::InvalidConfig(_)));
    assert_eq!(live_children.load(Ordering::Acquire), 0);
}

#[tokio::test]
async fn adversarial_child_covers_unicode_chunks_256kb_truncation_crash_stderr_redaction_and_oversized_frame()
 {
    let data_dir = tempfile::tempdir().expect("tempdir");

    // Adversarial Node fixture supporting:
    // - UNICODE_SPLIT: writes a single JSON-RPC notification containing raw U+2028 & U+2029 split mid-UTF-8
    // - HUGE_TOOL: emits tool_call_update with >256 KB rawOutput
    // - CRASH_SECRET: floods stderr with >5 KB + secrets (without trailing newline) then exits 1
    // - OVERSIZED_FRAME: writes a JSONL line exceeding driver max_line_bytes
    let script = r#"
const writeRaw = (buf) => process.stdout.write(buf);
const writeMsg = (m) => writeRaw(Buffer.from(JSON.stringify(m) + "\n", "utf8"));
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf("\n")) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.method === "initialize") {
      writeMsg({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
    } else if (msg.method === "session/new") {
      writeMsg({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "adv-1" } });
    } else if (msg.method === "session/prompt") {
      const text = (msg.params.prompt || []).map(b => b.text || "").join("");
      if (text === "UNICODE_SPLIT") {
        const raw = Buffer.from(
          '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"adv-1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"hi\u2028mid\u2029end"}}}}\n',
          "utf8"
        );
        const pos = raw.indexOf(0xE2) + 1;
        writeRaw(raw.subarray(0, pos));
        setTimeout(() => {
          writeRaw(raw.subarray(pos));
          writeMsg({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
        }, 15);
      } else if (text === "HUGE_TOOL") {
        const huge = "中".repeat(100000);
        writeMsg({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: "adv-1",
            update: {
              sessionUpdate: "tool_call_update",
              toolCallId: "tc-huge",
              status: "completed",
              rawOutput: huge
            }
          }
        });
        writeMsg({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
      } else if (text === "CRASH_SECRET") {
        for (let i = 0; i < 80; i++) {
          process.stderr.write("noise-" + i + " Bearer leaked-bearer-token-9999 sk-ant-secret1234567890\n");
        }
        process.stderr.write("eof-partial dyn-live-secret-42");
        process.exit(1);
      } else if (text === "OVERSIZED_FRAME") {
        writeRaw(Buffer.from('{"pad":"' + "x".repeat(4096) + '"}\n', "utf8"));
      }
    }
  }
});
"#;

    // 1. UNICODE_SPLIT + HUGE_TOOL on normal limit
    let (driver, live_1) = make_driver(maltor_agents::DEFAULT_MAX_LINE_BYTES);
    let conn = driver
        .connect(AgentSpawnSpec {
            command: "node".to_owned(),
            args: vec!["-e".to_owned(), script.to_owned()],
            ..AgentSpawnSpec::default()
        })
        .await
        .expect("connect adv");
    let session = conn
        .create_session(CreateAgentSessionOptions {
            cwd: data_dir.path().to_path_buf(),
            ..CreateAgentSessionOptions::default()
        })
        .await
        .expect("session");
    let events: Arc<Mutex<Vec<CanonicalAgentEvent>>> = Arc::new(Mutex::new(Vec::new()));
    let events_cb = Arc::clone(&events);
    let _sub = session.on_event(Arc::new(move |ev| {
        events_cb.lock().expect("lock").push(ev);
    }));

    let res = session
        .start_turn("UNICODE_SPLIT".to_owned(), None)
        .expect("start unicode")
        .done
        .await
        .expect("unicode turn completes");
    assert_eq!(res.stop_reason, "end_turn");
    {
        let captured = events.lock().expect("lock");
        assert_eq!(
            collect_text_deltas(&captured, None),
            "hi\u{2028}mid\u{2029}end"
        );
    }

    let res_huge = session
        .start_turn("HUGE_TOOL".to_owned(), None)
        .expect("start huge tool")
        .done
        .await
        .expect("huge tool completes");
    assert_eq!(res_huge.stop_reason, "end_turn");
    {
        let captured = events.lock().expect("lock");
        let tool_ev = captured
            .iter()
            .find_map(|e| match &e.payload {
                CanonicalAgentEventPayload::ToolUpdate {
                    tool_call_id,
                    raw_output,
                    truncated,
                    ..
                } if tool_call_id == "tc-huge" => Some((raw_output.clone(), *truncated)),
                _ => None,
            })
            .expect("tool update captured");
        assert!(tool_ev.1, "rawOutput > 256 KB must set truncated: true");
        let out_str = tool_ev
            .0
            .as_ref()
            .and_then(|v| v.as_str())
            .expect("truncated string");
        assert!(out_str.len() <= MAX_RAW_OUTPUT_BYTES);
    }
    conn.close(None).await.expect("close adv 1");

    // 2. CRASH_SECRET: mid-turn crash with secret-bearing >5 KB stderr & EOF flush
    let conn_crash = driver
        .connect(AgentSpawnSpec {
            command: "node".to_owned(),
            args: vec!["-e".to_owned(), script.to_owned()],
            dynamic_secrets: vec!["dyn-live-secret-42".to_owned()],
            ..AgentSpawnSpec::default()
        })
        .await
        .expect("connect crash");
    let session_crash = conn_crash
        .create_session(CreateAgentSessionOptions {
            cwd: data_dir.path().to_path_buf(),
            ..CreateAgentSessionOptions::default()
        })
        .await
        .expect("session crash");
    let crash_err = session_crash
        .start_turn("CRASH_SECRET".to_owned(), None)
        .expect("start crash")
        .done
        .await
        .expect_err("crash turn must fail");
    let stderr_tail = match &crash_err {
        AgentError::ProcessExited { stderr_tail, .. }
        | AgentError::Protocol { stderr_tail, .. } => stderr_tail.clone(),
        other => panic!("expected ProcessExited/Protocol with stderr_tail, got {other:?}"),
    };
    assert!(stderr_tail.len() <= STDERR_TAIL_MAX_BYTES);
    assert!(
        stderr_tail.contains("eof-partial [REDACTED]"),
        "expected flushed EOF redacted line in stderr_tail: `{stderr_tail}`"
    );
    assert!(!stderr_tail.contains("leaked-bearer-token-9999"));
    assert!(!stderr_tail.contains("sk-ant-secret1234567890"));
    assert!(!stderr_tail.contains("dyn-live-secret-42"));
    conn_crash.close(None).await.expect("close crash");

    // 3. OVERSIZED_FRAME: live JsonLineFramer hard byte cap enforced on stdout
    let (small_driver, live_2) = make_driver(1024);
    let conn_over = small_driver
        .connect(AgentSpawnSpec {
            command: "node".to_owned(),
            args: vec!["-e".to_owned(), script.to_owned()],
            ..AgentSpawnSpec::default()
        })
        .await
        .expect("connect oversized");
    let session_over = conn_over
        .create_session(CreateAgentSessionOptions {
            cwd: data_dir.path().to_path_buf(),
            ..CreateAgentSessionOptions::default()
        })
        .await
        .expect("session oversized");
    let over_err = session_over
        .start_turn("OVERSIZED_FRAME".to_owned(), None)
        .expect("start oversized")
        .done
        .await
        .expect_err("oversized frame must fail closed");
    assert!(
        matches!(
            over_err,
            AgentError::Protocol { .. }
                | AgentError::ProcessExited { .. }
                | AgentError::FrameTooLarge { .. }
        ),
        "unexpected error for oversized frame: {over_err:?}"
    );
    conn_over.close(None).await.expect("close oversized");
    assert_eq!(live_1.load(Ordering::Acquire), 0);
    assert_eq!(live_2.load(Ordering::Acquire), 0);
}
