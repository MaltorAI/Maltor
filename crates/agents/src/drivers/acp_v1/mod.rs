//! Official `agent-client-protocol` v1 Client driver (quarantined SDK boundary).
//!
//! All `agent_client_protocol` types remain strictly private to this module tree.

mod transport;

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::{self, schema};
use agent_client_protocol::{Agent, Client};
use futures::future::BoxFuture;
use tokio::io::AsyncReadExt;
use tokio::sync::{oneshot, watch};
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::driver::{
    AgentCapabilities, AgentConnection, AgentDriver, AgentEventListener, AgentInfo,
    AgentMcpServerConfig, AgentMcpTransport, AgentPermissionOption, AgentPermissionRequest,
    AgentSession, AgentSpawnSpec, AgentTurnHandle, CanonicalAgentEvent, CanonicalAgentEventPayload,
    CreateAgentSessionOptions, EventSubscription, PermissionDecision, PermissionRequestHandler,
    StderrLineHook, TurnResult,
};
use crate::error::AgentError;
use crate::framing::DEFAULT_MAX_LINE_BYTES;
use crate::profiles::{apply_agy_dialect, apply_profile_env, build_agy_meta, parse_agy_turn_usage};
use crate::security::{SanitizedStderrTail, SecretRedactor, build_child_env, truncate_raw_output};
use crate::spawner::{BoxedAsyncRead, ProcessSpawner, SpawnRequest, SpawnedProcess};

const DEFAULT_KILL_GRACE: Duration = Duration::from_secs(2);
const STDERR_FLUSH_WAIT: Duration = Duration::from_millis(250);
const TASK_JOIN_TIMEOUT: Duration = Duration::from_secs(2);

/// Configuration for [`AcpV1Driver`].
pub struct AcpV1DriverConfig {
    /// Opaque daemon instance identifier stamped onto emitted events.
    pub daemon_instance_id: String,
    /// Injected process spawner (`shell: false`).
    pub spawner: Arc<dyn ProcessSpawner>,
    /// Default client version advertised in `initialize.clientInfo`.
    pub default_client_version: String,
    /// Maximum incoming JSONL frame size in bytes.
    pub max_line_bytes: usize,
}

impl std::fmt::Debug for AcpV1DriverConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AcpV1DriverConfig")
            .field("daemon_instance_id", &self.daemon_instance_id)
            .field("default_client_version", &self.default_client_version)
            .field("max_line_bytes", &self.max_line_bytes)
            .finish()
    }
}

impl AcpV1DriverConfig {
    /// Build a driver configuration with default 16 MiB JSONL line limit.
    #[must_use]
    pub fn new(daemon_instance_id: impl Into<String>, spawner: Arc<dyn ProcessSpawner>) -> Self {
        Self {
            daemon_instance_id: daemon_instance_id.into(),
            spawner,
            default_client_version: "0.1.0".to_owned(),
            max_line_bytes: DEFAULT_MAX_LINE_BYTES,
        }
    }
}

/// ACP v1 client driver backed by the quarantined `agent-client-protocol` SDK.
pub struct AcpV1Driver {
    config: AcpV1DriverConfig,
}

impl std::fmt::Debug for AcpV1Driver {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AcpV1Driver")
            .field("config", &self.config)
            .finish()
    }
}

impl AcpV1Driver {
    /// Construct a new ACP v1 driver using the injected `ProcessSpawner`.
    #[must_use]
    pub fn new(config: AcpV1DriverConfig) -> Self {
        Self { config }
    }
}

impl AgentDriver for AcpV1Driver {
    fn protocol_name(&self) -> &'static str {
        "acp-v1"
    }

    fn connect(
        &self,
        spec: AgentSpawnSpec,
    ) -> BoxFuture<'_, Result<Arc<dyn AgentConnection>, AgentError>> {
        Box::pin(async move {
            let spawn_request = prepare_spawn_request(&spec)?;
            let redactor = SecretRedactor::with_dynamic_secrets(spec.dynamic_secrets.clone());
            let child = self.config.spawner.spawn(spawn_request).await?;
            let pid = child.process.pid();

            let (stderr_state, stderr_done_rx, stderr_task) =
                spawn_stderr_collector(child.stderr, redactor.clone(), spec.on_stderr_line.clone());

            let lines = transport::build_lines_transport(
                child.stdin,
                child.stdout,
                self.config.max_line_bytes,
                redactor.clone(),
                spec.on_wire_trace.clone(),
            );

            let session_routers: Arc<Mutex<HashMap<String, Arc<SessionRouter>>>> =
                Arc::new(Mutex::new(HashMap::new()));
            let routers_for_notif = Arc::clone(&session_routers);
            let routers_for_perm = Arc::clone(&session_routers);
            let perm_handler = spec.on_permission_request.clone();

            let (ready_tx, ready_rx) = oneshot::channel::<v1::ConnectionTo<Agent>>();
            let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

            let driver_task = tokio::spawn(async move {
                Client
                    .v1()
                    .name("maltord")
                    .on_receive_notification(
                        async move |notif: schema::SessionNotification, _cx| {
                            let session_id = notif.session_id.to_string();
                            let router = routers_for_notif
                                .lock()
                                .ok()
                                .and_then(|map| map.get(&session_id).cloned());
                            if let Some(router) = router {
                                map_session_update_to_event(&notif.update, &router);
                            }
                            Ok(())
                        },
                        agent_client_protocol::on_receive_notification!(),
                    )
                    .on_receive_request(
                        async move |req: schema::RequestPermissionRequest, responder, _cx| {
                            let session_id = req.session_id.to_string();
                            let tool_call_id = req.tool_call.tool_call_id.to_string();
                            let title = req.tool_call.fields.title.clone();
                            let mapped_options: Vec<AgentPermissionOption> = req
                                .options
                                .iter()
                                .map(|opt| AgentPermissionOption {
                                    option_id: opt.option_id.to_string(),
                                    name: opt.name.clone(),
                                    kind: permission_kind_to_str(opt.kind).to_owned(),
                                })
                                .collect();

                            let router = routers_for_perm
                                .lock()
                                .ok()
                                .and_then(|map| map.get(&session_id).cloned());
                            if let Some(router) = router {
                                router.emit(CanonicalAgentEventPayload::PermissionRequest {
                                    session_id: session_id.clone(),
                                    tool_call_id: tool_call_id.clone(),
                                    title: title.clone(),
                                    options: mapped_options.clone(),
                                });
                            }

                            let handler = perm_handler.clone();
                            let request_payload = AgentPermissionRequest {
                                session_id,
                                tool_call_id,
                                title,
                                options: mapped_options,
                            };

                            // Spawn so interactive permission waits never block incoming session updates.
                            tokio::spawn(async move {
                                let outcome =
                                    resolve_permission_fail_closed(handler, request_payload).await;
                                let _ = responder
                                    .respond(schema::RequestPermissionResponse::new(outcome));
                            });

                            Ok(())
                        },
                        agent_client_protocol::on_receive_request!(),
                    )
                    .connect_with(lines, async move |cx| {
                        let _ = ready_tx.send(cx.clone());
                        tokio::select! {
                            _ = shutdown_rx => {}
                            _ = cx.terminated() => {}
                        }
                        Ok(())
                    })
                    .await
            });

            let cx = match ready_rx.await {
                Ok(cx) => cx,
                Err(_) => {
                    let _ = child.process.kill(DEFAULT_KILL_GRACE).await;
                    wait_stderr_flush(&stderr_done_rx).await;
                    let stderr_tail = snapshot_stderr(&stderr_state);
                    return Err(AgentError::Protocol {
                        message: "ACP client driver terminated before becoming ready".to_owned(),
                        stderr_tail,
                    });
                }
            };

            let client_version = spec
                .client_version
                .unwrap_or_else(|| self.config.default_client_version.clone());

            // Advertise default ClientCapabilities: fs.read_text_file=false, fs.write_text_file=false,
            // terminal=false, disabling client fs/* and terminal/* callbacks.
            let init_req = schema::InitializeRequest::new(ProtocolVersion::V1)
                .client_info(schema::Implementation::new("maltord", client_version))
                .client_capabilities(schema::ClientCapabilities::new());

            let init_resp = match cx.send_request(init_req).block_task().await {
                Ok(resp) => resp,
                Err(err) => {
                    let _ = shutdown_connection_resources(
                        child.process.as_ref(),
                        Some(shutdown_tx),
                        Some(driver_task),
                        Some(stderr_task),
                        None,
                    )
                    .await;
                    let stderr_tail = snapshot_stderr(&stderr_state);
                    return Err(AgentError::Protocol {
                        message: redactor.redact(&format!("ACP initialize failed: {err}")),
                        stderr_tail,
                    });
                }
            };

            let capabilities = normalize_capabilities(&init_resp.agent_capabilities);
            let agent_info = init_resp.agent_info.map(|info| AgentInfo {
                name: info.name,
                version: info.version,
            });
            let protocol_version = init_resp.protocol_version.as_u16();

            Ok(Arc::new(AcpV1Connection {
                daemon_instance_id: self.config.daemon_instance_id.clone(),
                protocol_version,
                pid,
                capabilities,
                agent_info,
                cx,
                process: child.process,
                session_routers,
                redactor,
                stderr_state,
                stderr_done_rx,
                closed: Arc::new(AtomicBool::new(false)),
                shutdown_tx: Mutex::new(Some(shutdown_tx)),
                driver_task: tokio::sync::Mutex::new(Some(driver_task)),
                stderr_task: tokio::sync::Mutex::new(Some(stderr_task)),
            }) as Arc<dyn AgentConnection>)
        })
    }
}

struct AcpV1Connection {
    daemon_instance_id: String,
    protocol_version: u16,
    pid: Option<u32>,
    capabilities: AgentCapabilities,
    agent_info: Option<AgentInfo>,
    cx: v1::ConnectionTo<Agent>,
    process: Arc<dyn SpawnedProcess>,
    session_routers: Arc<Mutex<HashMap<String, Arc<SessionRouter>>>>,
    redactor: SecretRedactor,
    stderr_state: Arc<Mutex<SanitizedStderrTail>>,
    stderr_done_rx: watch::Receiver<bool>,
    closed: Arc<AtomicBool>,
    shutdown_tx: Mutex<Option<oneshot::Sender<()>>>,
    driver_task: tokio::sync::Mutex<Option<JoinHandle<agent_client_protocol::Result<()>>>>,
    stderr_task: tokio::sync::Mutex<Option<JoinHandle<()>>>,
}

impl AgentConnection for AcpV1Connection {
    fn protocol_version(&self) -> u16 {
        self.protocol_version
    }

    fn pid(&self) -> Option<u32> {
        self.pid
    }

    fn capabilities(&self) -> &AgentCapabilities {
        &self.capabilities
    }

    fn agent_info(&self) -> Option<&AgentInfo> {
        self.agent_info.as_ref()
    }

    fn stderr_tail(&self) -> String {
        snapshot_stderr(&self.stderr_state)
    }

    fn create_session(
        &self,
        options: CreateAgentSessionOptions,
    ) -> BoxFuture<'_, Result<Arc<dyn AgentSession>, AgentError>> {
        Box::pin(async move {
            if self.closed.load(Ordering::Acquire) {
                return Err(AgentError::Closed);
            }

            let mut req = schema::NewSessionRequest::new(options.cwd)
                .mcp_servers(to_sdk_mcp_servers(&options.mcp_servers));
            if let Some(agy_meta) = options.agy_meta.as_ref().and_then(build_agy_meta) {
                req = req.meta(agy_meta);
            }

            let resp = self
                .cx
                .send_request(req)
                .block_task()
                .await
                .map_err(|err| AgentError::Protocol {
                    message: self
                        .redactor
                        .redact(&format!("ACP session/new failed: {err}")),
                    stderr_tail: snapshot_stderr(&self.stderr_state),
                })?;

            let session_id = resp.session_id.to_string();
            let router = Arc::new(SessionRouter::new(self.daemon_instance_id.clone()));
            if let Ok(mut map) = self.session_routers.lock() {
                map.insert(session_id.clone(), Arc::clone(&router));
            }

            Ok(Arc::new(AcpV1Session {
                session_id,
                cx: self.cx.clone(),
                router,
                turn_active: Arc::new(AtomicBool::new(false)),
                conn_closed: Arc::clone(&self.closed),
                process: Arc::clone(&self.process),
                redactor: self.redactor.clone(),
                stderr_state: Arc::clone(&self.stderr_state),
                stderr_done_rx: self.stderr_done_rx.clone(),
            }) as Arc<dyn AgentSession>)
        })
    }

    fn close(&self, grace: Option<Duration>) -> BoxFuture<'_, Result<(), AgentError>> {
        Box::pin(async move {
            if self.closed.swap(true, Ordering::AcqRel) {
                return Ok(());
            }

            let shutdown_tx = self.shutdown_tx.lock().ok().and_then(|mut g| g.take());
            let driver_task = self.driver_task.lock().await.take();
            let stderr_task = self.stderr_task.lock().await.take();
            shutdown_connection_resources(
                self.process.as_ref(),
                shutdown_tx,
                driver_task,
                stderr_task,
                grace,
            )
            .await
        })
    }
}

struct AcpV1Session {
    session_id: String,
    cx: v1::ConnectionTo<Agent>,
    router: Arc<SessionRouter>,
    turn_active: Arc<AtomicBool>,
    conn_closed: Arc<AtomicBool>,
    process: Arc<dyn SpawnedProcess>,
    redactor: SecretRedactor,
    stderr_state: Arc<Mutex<SanitizedStderrTail>>,
    stderr_done_rx: watch::Receiver<bool>,
}

struct ActiveTurnGuard {
    flag: Arc<AtomicBool>,
}

impl Drop for ActiveTurnGuard {
    fn drop(&mut self) {
        self.flag.store(false, Ordering::Release);
    }
}

impl AgentSession for AcpV1Session {
    fn session_id(&self) -> &str {
        &self.session_id
    }

    fn on_event(&self, listener: AgentEventListener) -> EventSubscription {
        self.router.add_listener(listener)
    }

    fn start_turn(
        &self,
        prompt: String,
        explicit_run_id: Option<String>,
    ) -> Result<AgentTurnHandle, AgentError> {
        if self.conn_closed.load(Ordering::Acquire) {
            return Err(AgentError::Closed);
        }
        if self
            .turn_active
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return Err(AgentError::SessionBusy {
                session_id: self.session_id.clone(),
            });
        }

        let run_id = explicit_run_id.unwrap_or_else(|| format!("run-{}", Uuid::new_v4()));
        self.router.set_active_run(run_id.clone());

        let guard = ActiveTurnGuard {
            flag: Arc::clone(&self.turn_active),
        };
        let session_id = self.session_id.clone();
        let cx = self.cx.clone();
        let router = Arc::clone(&self.router);
        let process = Arc::clone(&self.process);
        let redactor = self.redactor.clone();
        let stderr_state = Arc::clone(&self.stderr_state);
        let stderr_done_rx = self.stderr_done_rx.clone();

        let (done_tx, done_rx) = oneshot::channel();
        tokio::spawn(async move {
            let _guard = guard;
            let req = schema::PromptRequest::new(
                session_id,
                vec![schema::ContentBlock::Text(schema::TextContent::new(prompt))],
            );

            let outcome = match cx.send_request(req).block_task().await {
                Ok(resp) => {
                    let stop_reason = stop_reason_to_str(resp.stop_reason).to_owned();
                    let turn_usage = resp.meta.as_ref().and_then(parse_agy_turn_usage);
                    router.emit(CanonicalAgentEventPayload::TurnFinished {
                        stop_reason: stop_reason.clone(),
                    });
                    Ok(TurnResult {
                        stop_reason,
                        turn_usage,
                    })
                }
                Err(err) => {
                    wait_stderr_flush(&stderr_done_rx).await;
                    let stderr_tail = snapshot_stderr(&stderr_state);
                    let redacted_msg = redactor.redact(&err.to_string());
                    router.emit(CanonicalAgentEventPayload::Error {
                        message: redacted_msg.clone(),
                        code: None,
                    });

                    // Check if the child process actually exited to surface ProcessExited cleanly.
                    let exited =
                        tokio::time::timeout(Duration::from_millis(100), process.wait()).await;
                    match exited {
                        Ok(Ok(status)) => Err(AgentError::ProcessExited {
                            exit_code: status.code,
                            message: redacted_msg,
                            stderr_tail,
                        }),
                        _ => Err(AgentError::Protocol {
                            message: redacted_msg,
                            stderr_tail,
                        }),
                    }
                }
            };

            let _ = done_tx.send(outcome);
        });

        Ok(AgentTurnHandle {
            run_id,
            done: Box::pin(async move { done_rx.await.map_err(|_| AgentError::Closed)? }),
        })
    }

    fn cancel_turn(&self) -> BoxFuture<'_, Result<(), AgentError>> {
        let session_id = self.session_id.clone();
        let cx = self.cx.clone();
        Box::pin(async move {
            let _ = cx.send_notification(schema::CancelNotification::new(session_id));
            Ok(())
        })
    }
}

struct ActiveRunState {
    run_id: String,
    seq: u64,
}

struct SessionRouter {
    daemon_instance_id: String,
    active_run: Mutex<Option<ActiveRunState>>,
    next_listener_id: AtomicU64,
    listeners: Arc<Mutex<Vec<(u64, AgentEventListener)>>>,
}

impl SessionRouter {
    fn new(daemon_instance_id: String) -> Self {
        Self {
            daemon_instance_id,
            active_run: Mutex::new(None),
            next_listener_id: AtomicU64::new(1),
            listeners: Arc::new(Mutex::new(Vec::new())),
        }
    }

    fn set_active_run(&self, run_id: String) {
        if let Ok(mut guard) = self.active_run.lock() {
            *guard = Some(ActiveRunState { run_id, seq: 0 });
        }
    }

    fn add_listener(&self, listener: AgentEventListener) -> EventSubscription {
        let id = self.next_listener_id.fetch_add(1, Ordering::Relaxed);
        if let Ok(mut guard) = self.listeners.lock() {
            guard.push((id, listener));
        }
        let listeners = Arc::clone(&self.listeners);
        EventSubscription::new(move || {
            if let Ok(mut guard) = listeners.lock() {
                guard.retain(|(entry_id, _)| *entry_id != id);
            }
        })
    }

    fn emit(&self, payload: CanonicalAgentEventPayload) {
        let (run_id, seq) = match self.active_run.lock() {
            Ok(mut guard) => {
                let state = guard.get_or_insert_with(|| ActiveRunState {
                    run_id: format!("run-{}", Uuid::new_v4()),
                    seq: 0,
                });
                state.seq = state.seq.saturating_add(1);
                (state.run_id.clone(), state.seq)
            }
            Err(_) => return,
        };

        let event = CanonicalAgentEvent {
            daemon_instance_id: self.daemon_instance_id.clone(),
            run_id,
            seq,
            event_id: Uuid::new_v4().to_string(),
            occurred_at: now_rfc3339_utc(),
            payload,
        };

        // Clone listener Arcs under short lock, then invoke callbacks outside lock.
        let snapshot: Vec<AgentEventListener> = match self.listeners.lock() {
            Ok(guard) => guard.iter().map(|(_, cb)| Arc::clone(cb)).collect(),
            Err(_) => return,
        };

        for listener in snapshot {
            listener(event.clone());
        }
    }
}

fn prepare_spawn_request(spec: &AgentSpawnSpec) -> Result<SpawnRequest, AgentError> {
    if spec.command.trim().is_empty() {
        return Err(AgentError::InvalidConfig(
            "agent command must not be empty".to_owned(),
        ));
    }

    let home_dir = spec.home_dir.clone().or_else(|| {
        std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)
    });

    let mut args = spec.args.clone();
    let mut env_overrides: BTreeMap<String, Option<String>> = BTreeMap::new();

    if let Some(profile) = &spec.profile {
        let profile_env = apply_profile_env(profile, home_dir.as_deref())?;
        env_overrides.extend(profile_env);
    }

    if let Some(agy_cfg) = &spec.agy_dialect {
        apply_agy_dialect(agy_cfg, &mut args, &mut env_overrides, home_dir.as_deref())?;
    }

    for (key, value) in &spec.env {
        env_overrides.insert(key.clone(), value.clone());
    }

    // Filter via `vars_os` so non-UTF-8 host variables on Unix never panic `std::env::vars()`.
    let inherited_env = std::env::vars_os()
        .filter_map(|(key, value)| Some((key.into_string().ok()?, value.into_string().ok()?)));
    let env = build_child_env(inherited_env, &env_overrides)?;

    Ok(SpawnRequest {
        command: spec.command.clone(),
        args,
        cwd: spec.cwd.clone(),
        env,
    })
}

fn spawn_stderr_collector(
    mut stderr: BoxedAsyncRead,
    redactor: SecretRedactor,
    on_stderr_line: Option<StderrLineHook>,
) -> (
    Arc<Mutex<SanitizedStderrTail>>,
    watch::Receiver<bool>,
    JoinHandle<()>,
) {
    let state = Arc::new(Mutex::new(SanitizedStderrTail::new(redactor)));
    let state_task = Arc::clone(&state);
    let (done_tx, done_rx) = watch::channel(false);

    let handle = tokio::spawn(async move {
        let mut buf = [0u8; 4096];
        loop {
            match stderr.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let lines = match state_task.lock() {
                        Ok(mut tail) => tail.push_bytes(&buf[..n]),
                        Err(_) => Vec::new(),
                    };
                    if let Some(hook) = &on_stderr_line {
                        for line in &lines {
                            hook(line);
                        }
                    }
                }
            }
        }
        // Guarantee EOF flush of any partial trailing stderr bytes.
        if let Ok(mut tail) = state_task.lock() {
            let _ = tail.finish();
        }
        let _ = done_tx.send(true);
    });

    (state, done_rx, handle)
}

async fn wait_stderr_flush(done_rx: &watch::Receiver<bool>) {
    if *done_rx.borrow() {
        return;
    }
    let mut rx = done_rx.clone();
    let _ = tokio::time::timeout(STDERR_FLUSH_WAIT, async move {
        while !*rx.borrow() {
            if rx.changed().await.is_err() {
                break;
            }
        }
    })
    .await;
}

fn snapshot_stderr(state: &Arc<Mutex<SanitizedStderrTail>>) -> String {
    state.lock().map(|tail| tail.snapshot()).unwrap_or_default()
}

async fn resolve_permission_fail_closed(
    handler: Option<PermissionRequestHandler>,
    request: AgentPermissionRequest,
) -> schema::RequestPermissionOutcome {
    let Some(handler) = handler else {
        return schema::RequestPermissionOutcome::Cancelled;
    };

    // Run handler inside a spawned task so even a panic in caller code fails closed cleanly.
    let join_result = tokio::spawn(async move { (handler)(request).await }).await;
    match join_result {
        Ok(Ok(PermissionDecision::Selected { option_id })) => {
            schema::RequestPermissionOutcome::Selected(schema::SelectedPermissionOutcome::new(
                option_id,
            ))
        }
        Ok(Ok(PermissionDecision::Cancelled)) | Ok(Err(_)) | Err(_) => {
            schema::RequestPermissionOutcome::Cancelled
        }
    }
}

fn normalize_capabilities(raw: &schema::AgentCapabilities) -> AgentCapabilities {
    let session = &raw.session_capabilities;
    let prompt = &raw.prompt_capabilities;
    let mcp = &raw.mcp_capabilities;

    AgentCapabilities {
        load_session: raw.load_session,
        resume_session: session.resume.is_some(),
        list_sessions: session.list.is_some(),
        fork_session: session.fork.is_some(),
        close_session: session.close.is_some(),
        image_input: prompt.image,
        audio_input: prompt.audio,
        embedded_context: prompt.embedded_context,
        mcp_http: mcp.http,
        mcp_sse: mcp.sse,
        system_prompt: session.system_prompt.is_some(),
    }
}

fn to_sdk_mcp_servers(servers: &[AgentMcpServerConfig]) -> Vec<schema::McpServer> {
    servers
        .iter()
        .map(|srv| {
            let headers: Vec<schema::HttpHeader> = srv
                .headers
                .iter()
                .map(|h| schema::HttpHeader::new(h.name.clone(), h.value.clone()))
                .collect();
            match srv.transport {
                AgentMcpTransport::Http => schema::McpServer::Http(
                    schema::McpServerHttp::new(srv.name.clone(), srv.url.clone()).headers(headers),
                ),
                AgentMcpTransport::Sse => schema::McpServer::Sse(
                    schema::McpServerSse::new(srv.name.clone(), srv.url.clone()).headers(headers),
                ),
            }
        })
        .collect()
}

async fn await_or_abort_task<T>(handle: Option<JoinHandle<T>>) {
    if let Some(mut task) = handle
        && tokio::time::timeout(TASK_JOIN_TIMEOUT, &mut task)
            .await
            .is_err()
    {
        task.abort();
    }
}

async fn shutdown_connection_resources(
    process: &dyn SpawnedProcess,
    shutdown_tx: Option<oneshot::Sender<()>>,
    driver_task: Option<JoinHandle<agent_client_protocol::Result<()>>>,
    stderr_task: Option<JoinHandle<()>>,
    grace: Option<Duration>,
) -> Result<(), AgentError> {
    if let Some(tx) = shutdown_tx {
        let _ = tx.send(());
    }
    let kill_res = process.kill(grace.unwrap_or(DEFAULT_KILL_GRACE)).await;
    await_or_abort_task(driver_task).await;
    await_or_abort_task(stderr_task).await;
    kill_res
}

fn bound_raw_output(raw: Option<serde_json::Value>) -> (Option<serde_json::Value>, bool) {
    match raw {
        Some(val) => {
            let res = truncate_raw_output(val);
            (Some(res.value), res.truncated)
        }
        None => (None, false),
    }
}

fn map_session_update_to_event(update: &schema::SessionUpdate, router: &SessionRouter) {
    match update {
        schema::SessionUpdate::AgentMessageChunk(chunk) => {
            if let Some(text) = extract_text_block(&chunk.content) {
                router.emit(CanonicalAgentEventPayload::TextDelta {
                    text,
                    message_id: chunk.message_id.as_ref().map(ToString::to_string),
                });
            }
        }
        schema::SessionUpdate::AgentThoughtChunk(chunk) => {
            if let Some(text) = extract_text_block(&chunk.content) {
                router.emit(CanonicalAgentEventPayload::ThoughtDelta {
                    text,
                    message_id: chunk.message_id.as_ref().map(ToString::to_string),
                });
            }
        }
        schema::SessionUpdate::ToolCall(tc) => {
            let (raw_output, truncated) = bound_raw_output(tc.raw_output.clone());
            router.emit(CanonicalAgentEventPayload::ToolUpdate {
                tool_call_id: tc.tool_call_id.to_string(),
                title: Some(tc.title.clone()),
                status: Some(tool_status_to_str(tc.status).to_owned()),
                raw_input: tc.raw_input.clone(),
                raw_output,
                truncated,
            });
        }
        schema::SessionUpdate::ToolCallUpdate(tcu) => {
            let (raw_output, truncated) = bound_raw_output(tcu.fields.raw_output.clone());
            router.emit(CanonicalAgentEventPayload::ToolUpdate {
                tool_call_id: tcu.tool_call_id.to_string(),
                title: tcu.fields.title.clone(),
                status: tcu
                    .fields
                    .status
                    .map(|st| tool_status_to_str(st).to_owned()),
                raw_input: tcu.fields.raw_input.clone(),
                raw_output,
                truncated,
            });
        }
        schema::SessionUpdate::UsageUpdate(usage) => {
            let turn_usage = usage.meta.as_ref().and_then(parse_agy_turn_usage);
            router.emit(CanonicalAgentEventPayload::UsagePatch {
                used: Some(usage.used),
                size: Some(usage.size),
                cost_amount: usage.cost.as_ref().map(|c| c.amount),
                cost_currency: usage.cost.as_ref().map(|c| c.currency.clone()),
                turn_usage,
            });
        }
        _ => {}
    }
}

fn extract_text_block(block: &schema::ContentBlock) -> Option<String> {
    match block {
        schema::ContentBlock::Text(text) => Some(text.text.clone()),
        _ => None,
    }
}

fn tool_status_to_str(status: schema::ToolCallStatus) -> &'static str {
    match status {
        schema::ToolCallStatus::Pending => "pending",
        schema::ToolCallStatus::InProgress => "in_progress",
        schema::ToolCallStatus::Completed => "completed",
        schema::ToolCallStatus::Failed => "failed",
        _ => "unknown",
    }
}

fn permission_kind_to_str(kind: schema::PermissionOptionKind) -> &'static str {
    match kind {
        schema::PermissionOptionKind::AllowOnce => "allow_once",
        schema::PermissionOptionKind::AllowAlways => "allow_always",
        schema::PermissionOptionKind::RejectOnce => "reject_once",
        schema::PermissionOptionKind::RejectAlways => "reject_always",
        _ => "unknown",
    }
}

fn stop_reason_to_str(reason: schema::StopReason) -> &'static str {
    match reason {
        schema::StopReason::EndTurn => "end_turn",
        schema::StopReason::MaxTokens => "max_tokens",
        schema::StopReason::MaxTurnRequests => "max_turn_requests",
        schema::StopReason::Refusal => "refusal",
        schema::StopReason::Cancelled => "cancelled",
        _ => "unknown",
    }
}

fn now_rfc3339_utc() -> String {
    let dur = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let secs = dur.as_secs();
    let millis = dur.subsec_millis();
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;

    // Howard Hinnant's civil-from-days algorithm (UTC proleptic Gregorian calendar).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { y + 1 } else { y };

    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z")
}
