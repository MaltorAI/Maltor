use std::collections::{BTreeMap, HashMap, VecDeque};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use axum::Router;
use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::{State, ws};
use axum::http::{HeaderMap, header};
use axum::response::Response;
use axum::routing::get;
use futures::stream::SplitSink;
use futures::{SinkExt, StreamExt};
use maltor_contract::errors::{DomainErrorEnvelope, ErrorCode};
#[cfg(test)]
use maltor_contract::events::thread::ThreadEventType;
use maltor_contract::events::ws::{
    HostStatusPayload, PtyOutputPayload, WsChannel, WsClientFrame, WsServerControlFrame,
    WsServerEventEnvelope,
};
use maltor_contract::ids::{DaemonInstanceId, EventId};
use serde_json::json;
use tokio::sync::{broadcast, mpsc, watch};
use tokio::time::Instant;
use uuid::Uuid;

use crate::domains::DomainBroadcastEvent;
use crate::pty::PtyDataEvent;
use crate::runtime::extract_bearer_header;
use crate::time::{now_unix_ms, now_utc_iso8601};
use crate::transport::state::MaltordState;

const AUTH_ERROR_CLOSE_CODE: u16 = 4001;
const MAX_PTY_COALESCE_BYTES: usize = 64 * 1024;
const MANUAL_PTY_CHANNEL_CAPACITY: usize = 1024;
const MAX_WS_MESSAGE_BYTES: usize = 64 * 1024;
const MAX_WS_FRAME_BYTES: usize = 64 * 1024;
const MAX_WS_WRITE_BUFFER_BYTES: usize = 2 * 1024 * 1024;
const MIN_HOST_STATUS_HEARTBEAT_INTERVAL: Duration = Duration::from_millis(50);

/// Default cadence for periodic `host.status` heartbeat snapshots published by a live `maltord`.
pub const DEFAULT_HOST_STATUS_HEARTBEAT_INTERVAL: Duration = Duration::from_secs(2);

#[derive(Clone)]
struct WsRouteState {
    hub: Arc<WsHub>,
}

/// Multiplexed WebSocket hub maintaining independent bounded replay ring buffers for
/// `host.status` and `pty.output` and bridging live domain and coalesced PTY streams.
pub struct WsHub {
    inner: Arc<WsHubInner>,
    shutdown_tx: watch::Sender<bool>,
}

impl Drop for WsHub {
    fn drop(&mut self) {
        self.shutdown();
    }
}

struct WsHubInner {
    state: MaltordState,
    ring_capacity: usize,
    next_client_id: AtomicU64,
    hub_state: Mutex<HubState>,
    manual_pty_tx: mpsc::Sender<(String, String)>,
}

struct HubState {
    channels: [ChannelBuffer; 2],
    clients: HashMap<u64, ClientEntry>,
}

struct ChannelBuffer {
    latest_seq: u64,
    events: VecDeque<WsServerEventEnvelope>,
}

impl ChannelBuffer {
    fn new(capacity: usize) -> Self {
        Self {
            latest_seq: 0,
            events: VecDeque::with_capacity(capacity.min(1024)),
        }
    }
}

struct ClientEntry {
    subscriptions: [bool; 2],
    tx: mpsc::Sender<WsServerControlFrame>,
}

struct ClientGuard {
    inner: Arc<WsHubInner>,
    client_id: u64,
}

impl Drop for ClientGuard {
    fn drop(&mut self) {
        self.inner.unregister_client(self.client_id);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum UpgradeAuth {
    None,
    Valid,
    Invalid,
}

const fn channel_index(channel: WsChannel) -> usize {
    match channel {
        WsChannel::HostStatus => 0,
        WsChannel::PtyOutput => 1,
    }
}

impl WsHub {
    /// Publishes an event onto `channel`, appending to its bounded replay ring buffer and
    /// fanning out to all authenticated subscribers.
    pub fn publish(
        &self,
        channel: WsChannel,
        event_type: impl Into<String>,
        payload: serde_json::Value,
    ) -> WsServerEventEnvelope {
        self.inner.publish(channel, event_type.into(), payload)
    }

    /// Captures and publishes a `host.status` snapshot reflecting current runs, pending approvals,
    /// and daemon uptime.
    pub async fn publish_host_status_snapshot(&self) -> WsServerEventEnvelope {
        self.inner.publish_host_status_snapshot().await
    }

    /// Spawns a background task publishing periodic `host.status` heartbeats until [`Self::shutdown`]
    /// or hub drop. Zero/tiny intervals are clamped to 50ms to prevent busy-spin loops.
    pub fn spawn_host_status_heartbeat(&self, interval: Duration) {
        let weak_inner = Arc::downgrade(&self.inner);
        let mut shutdown_rx = self.subscribe_shutdown();
        let cadence = interval.max(MIN_HOST_STATUS_HEARTBEAT_INTERVAL);

        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(cadence);
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            loop {
                tokio::select! {
                    _ = wait_for_shutdown(&mut shutdown_rx) => break,
                    _ = ticker.tick() => {}
                }
                let Some(inner) = weak_inner.upgrade() else {
                    break;
                };
                let _ = inner.publish_host_status_snapshot().await;
            }
        });
    }

    /// Enqueues a PTY output chunk into the per-`ptyId` coalescer.
    pub fn enqueue_pty_output(&self, pty_id: impl Into<String>, chunk: impl Into<String>) {
        let _ = self
            .inner
            .manual_pty_tx
            .try_send((pty_id.into(), chunk.into()));
    }

    /// Signals all active WebSocket connections and background bridge/coalescer tasks to shut down.
    pub fn shutdown(&self) {
        let _ = self.shutdown_tx.send(true);
    }

    fn subscribe_shutdown(&self) -> watch::Receiver<bool> {
        self.shutdown_tx.subscribe()
    }
}

async fn wait_for_shutdown(rx: &mut watch::Receiver<bool>) {
    if *rx.borrow() {
        return;
    }
    let _ = rx.wait_for(|stopped| *stopped).await;
}

impl WsHubInner {
    async fn publish_host_status_snapshot(&self) -> WsServerEventEnvelope {
        let active_runs = self.state.domains.runs.active_run_count();
        let pending_approvals = self
            .state
            .domains
            .approvals
            .count_pending()
            .await
            .ok()
            .and_then(|count| u32::try_from(count).ok())
            .unwrap_or(0);
        let uptime_ms = now_unix_ms().saturating_sub(self.state.started_at_ms);

        let payload = serde_json::to_value(HostStatusPayload {
            active_runs,
            pending_approvals,
            uptime_ms,
        })
        .unwrap_or_else(|_| {
            json!({
                "activeRuns": active_runs,
                "pendingApprovals": pending_approvals,
                "uptimeMs": uptime_ms,
            })
        });

        self.publish(WsChannel::HostStatus, "host.status".to_owned(), payload)
    }

    fn publish(
        &self,
        channel: WsChannel,
        event_type: String,
        payload: serde_json::Value,
    ) -> WsServerEventEnvelope {
        let idx = channel_index(channel);
        let mut guard = self
            .hub_state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);

        let buffer = &mut guard.channels[idx];
        buffer.latest_seq = buffer.latest_seq.saturating_add(1);
        let seq = buffer.latest_seq;
        let event_id =
            EventId::new(Uuid::new_v4().to_string()).unwrap_or_else(|_| EventId::from_seq(seq));
        let envelope = WsServerEventEnvelope {
            daemon_instance_id: self.state.daemon_instance_id.clone(),
            stream: channel,
            seq,
            event_id,
            occurred_at: now_utc_iso8601(),
            event_type,
            payload,
        };

        buffer.events.push_back(envelope.clone());
        while buffer.events.len() > self.ring_capacity {
            buffer.events.pop_front();
        }

        let frame = WsServerControlFrame::Event {
            event: envelope.clone(),
        };
        for client in guard.clients.values() {
            if client.subscriptions[idx] {
                let _ = client.tx.try_send(frame.clone());
            }
        }

        envelope
    }

    fn record_channel_lag(&self, channel: WsChannel, skipped: u64) {
        let idx = channel_index(channel);
        let mut guard = self
            .hub_state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let buffer = &mut guard.channels[idx];
        buffer.latest_seq = buffer.latest_seq.saturating_add(skipped.max(1));
        buffer.events.clear();
        let frame = WsServerControlFrame::ReplayTooOld {
            channel,
            oldest_available_seq: buffer.latest_seq.saturating_add(1),
            latest_seq: buffer.latest_seq,
        };
        for client in guard.clients.values() {
            if client.subscriptions[idx] {
                let _ = client.tx.try_send(frame.clone());
            }
        }
    }

    fn register_client(
        &self,
    ) -> (
        u64,
        mpsc::Sender<WsServerControlFrame>,
        mpsc::Receiver<WsServerControlFrame>,
    ) {
        let client_id = self.next_client_id.fetch_add(1, Ordering::Relaxed) + 1;
        let outbound_capacity = self.ring_capacity.saturating_mul(2).max(1024);
        let (tx, rx) = mpsc::channel(outbound_capacity);
        let mut guard = self
            .hub_state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.clients.insert(
            client_id,
            ClientEntry {
                subscriptions: [false, false],
                tx: tx.clone(),
            },
        );
        (client_id, tx, rx)
    }

    fn unregister_client(&self, client_id: u64) {
        let mut guard = self
            .hub_state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.clients.remove(&client_id);
    }

    fn subscribe(
        &self,
        client_id: u64,
        channel: WsChannel,
        last_seq: Option<u64>,
        daemon_instance_id: Option<DaemonInstanceId>,
    ) {
        let idx = channel_index(channel);
        let mut guard = self
            .hub_state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);

        let Some(client_tx) = guard.clients.get(&client_id).map(|c| c.tx.clone()) else {
            return;
        };

        // Step 1: Always check daemonInstanceId BEFORE lastSeq.
        if let Some(expected) = daemon_instance_id
            && expected != self.state.daemon_instance_id
        {
            let _ = client_tx.try_send(WsServerControlFrame::InstanceMismatch {
                expected_daemon_instance_id: expected,
                actual_daemon_instance_id: self.state.daemon_instance_id.clone(),
            });
            return;
        }

        // Step 2: Check replay cursor against bounded ring buffer.
        let latest_seq = guard.channels[idx].latest_seq;
        if let Some(cursor) = last_seq
            && let Some(oldest) = guard.channels[idx].events.front()
            && cursor < oldest.seq.saturating_sub(1)
        {
            let _ = client_tx.try_send(WsServerControlFrame::ReplayTooOld {
                channel,
                oldest_available_seq: oldest.seq,
                latest_seq,
            });
            return;
        }

        // Step 3: Enqueue replay events + ReplayComplete BEFORE marking subscribed so live
        // events published after releasing the lock are strictly ordered after ReplayComplete
        // with zero missed or duplicate frames.
        if let Some(cursor) = last_seq {
            for event in &guard.channels[idx].events {
                if event.seq > cursor {
                    let _ = client_tx.try_send(WsServerControlFrame::Event {
                        event: event.clone(),
                    });
                }
            }
        }
        let _ = client_tx.try_send(WsServerControlFrame::ReplayComplete {
            channel,
            latest_seq,
        });

        if let Some(client) = guard.clients.get_mut(&client_id) {
            client.subscriptions[idx] = true;
        }
    }

    fn unsubscribe(&self, client_id: u64, channel: WsChannel) {
        let idx = channel_index(channel);
        let mut guard = self
            .hub_state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(client) = guard.clients.get_mut(&client_id) {
            client.subscriptions[idx] = false;
        }
    }
}

/// Builds the `/ws` Axum router and returns both the router and a handle to the underlying
/// [`WsHub`] for deterministic status publishing and replay-ring testing.
pub fn build_ws_router_with_hub(state: MaltordState) -> (Router, Arc<WsHub>) {
    let ring_capacity = state.ws_ring_capacity.max(1);
    let (manual_pty_tx, manual_pty_rx) = mpsc::channel(MANUAL_PTY_CHANNEL_CAPACITY);
    let (shutdown_tx, _) = watch::channel(false);

    // Subscribe to live domain and PTY buses BEFORE spawning tasks so events emitted immediately
    // after router construction are never missed.
    let domain_rx = state.domains.subscribe_events();
    let pty_rx = state.pty_pool.subscribe_data();
    let pty_coalesce_window = state.pty_coalesce_window;

    let inner = Arc::new(WsHubInner {
        state,
        ring_capacity,
        next_client_id: AtomicU64::new(0),
        hub_state: Mutex::new(HubState {
            channels: [
                ChannelBuffer::new(ring_capacity),
                ChannelBuffer::new(ring_capacity),
            ],
            clients: HashMap::new(),
        }),
        manual_pty_tx,
    });

    spawn_domain_event_bridge(Arc::downgrade(&inner), domain_rx, shutdown_tx.subscribe());
    spawn_pty_coalescer(
        Arc::downgrade(&inner),
        pty_rx,
        manual_pty_rx,
        pty_coalesce_window,
        shutdown_tx.subscribe(),
    );

    let hub = Arc::new(WsHub { inner, shutdown_tx });
    let router = Router::new()
        .route("/ws", get(ws_upgrade_handler))
        .with_state(WsRouteState {
            hub: Arc::clone(&hub),
        });

    (router, hub)
}

/// Builds the `/ws` Axum router with an internal [`WsHub`].
pub fn build_ws_router(state: MaltordState) -> Router {
    let (router, _hub) = build_ws_router_with_hub(state);
    router
}

fn spawn_domain_event_bridge(
    weak_inner: Weak<WsHubInner>,
    mut domain_rx: broadcast::Receiver<DomainBroadcastEvent>,
    mut shutdown_rx: watch::Receiver<bool>,
) {
    tokio::spawn(async move {
        loop {
            let received = tokio::select! {
                _ = wait_for_shutdown(&mut shutdown_rx) => break,
                item = domain_rx.recv() => item,
            };

            let Some(inner) = weak_inner.upgrade() else {
                break;
            };

            match received {
                Ok(DomainBroadcastEvent::ThreadEvent(ev)) => {
                    let event_type = ev.event_type().as_str().to_owned();
                    match serde_json::to_value(&ev) {
                        Ok(payload) => {
                            let _ = inner.publish(WsChannel::HostStatus, event_type, payload);
                        }
                        Err(err) => {
                            tracing::warn!(%err, "failed to serialize ThreadEvent for WS publish");
                        }
                    }
                }
                Ok(DomainBroadcastEvent::ApprovalUpdated(approval)) => {
                    let _ = inner.publish(
                        WsChannel::HostStatus,
                        "approval.updated".to_owned(),
                        json!({ "approval": approval }),
                    );
                }
                Err(broadcast::error::RecvError::Lagged(skipped)) => {
                    tracing::warn!(
                        skipped,
                        "ws hub domain event subscriber lagged; notifying clients to resync"
                    );
                    inner.record_channel_lag(WsChannel::HostStatus, skipped);
                }
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    });
}

struct PendingPtyBatch {
    buffer: String,
    deadline: Instant,
}

fn flush_pty_chunk(inner: &WsHubInner, pty_id: String, chunk: String) {
    if chunk.is_empty() {
        return;
    }
    match serde_json::to_value(PtyOutputPayload { pty_id, chunk }) {
        Ok(payload) => {
            let _ = inner.publish(WsChannel::PtyOutput, "pty.output".to_owned(), payload);
        }
        Err(err) => {
            tracing::warn!(%err, "failed to serialize PtyOutputPayload for WS publish");
        }
    }
}

fn ingest_pty_chunk(
    inner: &WsHubInner,
    batches: &mut BTreeMap<String, PendingPtyBatch>,
    window: Duration,
    pty_id: String,
    data: String,
) {
    if data.is_empty() {
        return;
    }
    if window.is_zero() {
        flush_pty_chunk(inner, pty_id, data);
        return;
    }

    let now = Instant::now();
    let should_flush_now = {
        let entry = batches
            .entry(pty_id.clone())
            .or_insert_with(|| PendingPtyBatch {
                buffer: String::new(),
                deadline: now + window,
            });
        entry.buffer.push_str(&data);
        entry.buffer.len() >= MAX_PTY_COALESCE_BYTES
    };

    if should_flush_now && let Some(batch) = batches.remove(&pty_id) {
        flush_pty_chunk(inner, pty_id, batch.buffer);
    }
}

fn flush_expired_pty_batches(
    inner: &WsHubInner,
    batches: &mut BTreeMap<String, PendingPtyBatch>,
    now: Instant,
) {
    let expired_keys: Vec<String> = batches
        .iter()
        .filter(|&(_, v)| v.deadline <= now)
        .map(|(k, _)| k.clone())
        .collect();
    for key in expired_keys {
        if let Some(batch) = batches.remove(&key) {
            flush_pty_chunk(inner, key, batch.buffer);
        }
    }
}

fn spawn_pty_coalescer(
    weak_inner: Weak<WsHubInner>,
    mut pty_rx: broadcast::Receiver<PtyDataEvent>,
    mut manual_rx: mpsc::Receiver<(String, String)>,
    window: Duration,
    mut shutdown_rx: watch::Receiver<bool>,
) {
    tokio::spawn(async move {
        let mut batches: BTreeMap<String, PendingPtyBatch> = BTreeMap::new();
        let mut pty_closed = false;

        loop {
            if batches.is_empty() {
                tokio::select! {
                    _ = wait_for_shutdown(&mut shutdown_rx) => break,
                    item = pty_rx.recv(), if !pty_closed => {
                        let Some(inner) = weak_inner.upgrade() else { break; };
                        match item {
                            Ok(ev) => ingest_pty_chunk(&inner, &mut batches, window, ev.pty_id, ev.data),
                            Err(broadcast::error::RecvError::Lagged(skipped)) => {
                                tracing::warn!(skipped, "ws hub PTY data subscriber lagged");
                            }
                            Err(broadcast::error::RecvError::Closed) => {
                                pty_closed = true;
                            }
                        }
                    }
                    manual = manual_rx.recv() => {
                        let Some(inner) = weak_inner.upgrade() else { break; };
                        match manual {
                            Some((pty_id, chunk)) => ingest_pty_chunk(&inner, &mut batches, window, pty_id, chunk),
                            None => break,
                        }
                    }
                }
            } else {
                let next_deadline = batches
                    .values()
                    .map(|b| b.deadline)
                    .min()
                    .unwrap_or_else(Instant::now);

                tokio::select! {
                    _ = wait_for_shutdown(&mut shutdown_rx) => break,
                    _ = tokio::time::sleep_until(next_deadline) => {
                        let Some(inner) = weak_inner.upgrade() else { break; };
                        flush_expired_pty_batches(&inner, &mut batches, Instant::now());
                    }
                    item = pty_rx.recv(), if !pty_closed => {
                        let Some(inner) = weak_inner.upgrade() else { break; };
                        match item {
                            Ok(ev) => ingest_pty_chunk(&inner, &mut batches, window, ev.pty_id, ev.data),
                            Err(broadcast::error::RecvError::Lagged(skipped)) => {
                                tracing::warn!(skipped, "ws hub PTY data subscriber lagged");
                            }
                            Err(broadcast::error::RecvError::Closed) => {
                                pty_closed = true;
                            }
                        }
                    }
                    manual = manual_rx.recv() => {
                        let Some(inner) = weak_inner.upgrade() else { break; };
                        match manual {
                            Some((pty_id, chunk)) => ingest_pty_chunk(&inner, &mut batches, window, pty_id, chunk),
                            None => break,
                        }
                    }
                }
            }
        }
    });
}

async fn ws_upgrade_handler(
    ws: WebSocketUpgrade,
    headers: HeaderMap,
    State(route_state): State<WsRouteState>,
) -> Response {
    let upgrade_auth = evaluate_upgrade_auth(&headers, &route_state.hub.inner.state);
    // Pass `Arc<WsHubInner>` rather than `Arc<WsHub>` so active sockets never keep `WsHub` alive
    // past shutdown.
    let inner = Arc::clone(&route_state.hub.inner);
    let shutdown_rx = route_state.hub.subscribe_shutdown();

    ws.max_message_size(MAX_WS_MESSAGE_BYTES)
        .max_frame_size(MAX_WS_FRAME_BYTES)
        .max_write_buffer_size(MAX_WS_WRITE_BUFFER_BYTES)
        .on_upgrade(move |socket| handle_socket(socket, inner, shutdown_rx, upgrade_auth))
}

fn evaluate_upgrade_auth(headers: &HeaderMap, state: &MaltordState) -> UpgradeAuth {
    let mut values = headers.get_all(header::AUTHORIZATION).iter();
    let Some(first) = values.next() else {
        return UpgradeAuth::None;
    };
    if values.next().is_some() {
        return UpgradeAuth::Invalid;
    }
    let Ok(raw) = first.to_str() else {
        return UpgradeAuth::Invalid;
    };
    match extract_bearer_header(Some(raw)) {
        Some(token) if state.token_store.verify_bearer(token) => UpgradeAuth::Valid,
        _ => UpgradeAuth::Invalid,
    }
}

async fn handle_socket(
    socket: WebSocket,
    inner: Arc<WsHubInner>,
    mut shutdown_rx: watch::Receiver<bool>,
    upgrade_auth: UpgradeAuth,
) {
    let (mut ws_tx, mut ws_rx) = socket.split();
    let daemon_instance_id = inner.state.daemon_instance_id.clone();

    match upgrade_auth {
        UpgradeAuth::Invalid => {
            send_auth_error_and_close(&mut ws_tx, "Invalid bearer token on upgrade").await;
            return;
        }
        UpgradeAuth::Valid => {
            if !send_control_frame(
                &mut ws_tx,
                &WsServerControlFrame::AuthOk {
                    daemon_instance_id: daemon_instance_id.clone(),
                },
            )
            .await
            {
                return;
            }
        }
        UpgradeAuth::None => {
            let deadline = Instant::now() + inner.state.ws_auth_timeout;
            let authed = loop {
                let remaining = deadline.saturating_duration_since(Instant::now());
                if remaining.is_zero() {
                    send_auth_error_and_close(&mut ws_tx, "Authentication timeout").await;
                    return;
                }

                let next_msg = tokio::select! {
                    _ = wait_for_shutdown(&mut shutdown_rx) => return,
                    res = tokio::time::timeout(remaining, ws_rx.next()) => res,
                };

                match next_msg {
                    Err(_elapsed) => {
                        send_auth_error_and_close(&mut ws_tx, "Authentication timeout").await;
                        return;
                    }
                    Ok(None) | Ok(Some(Err(_))) | Ok(Some(Ok(Message::Close(_)))) => return,
                    Ok(Some(Ok(Message::Ping(payload)))) => {
                        if ws_tx.send(Message::Pong(payload)).await.is_err() {
                            return;
                        }
                    }
                    Ok(Some(Ok(Message::Pong(_)))) => {}
                    Ok(Some(Ok(Message::Text(text)))) => match parse_client_frame(&text) {
                        Ok(WsClientFrame::Auth { token }) => {
                            if inner.state.token_store.verify_bearer(&token) {
                                break true;
                            }
                            send_auth_error_and_close(&mut ws_tx, "Invalid bearer token").await;
                            return;
                        }
                        Ok(_) => {
                            send_auth_error_and_close(
                                &mut ws_tx,
                                "Authentication required before sending frames",
                            )
                            .await;
                            return;
                        }
                        Err(reason) => {
                            send_auth_error_and_close(&mut ws_tx, reason).await;
                            return;
                        }
                    },
                    Ok(Some(Ok(Message::Binary(bytes)))) => {
                        if bytes.len() > MAX_WS_MESSAGE_BYTES {
                            send_auth_error_and_close(
                                &mut ws_tx,
                                "Frame exceeds maximum allowed size",
                            )
                            .await;
                            return;
                        }
                        match std::str::from_utf8(&bytes) {
                            Ok(text) => match parse_client_frame(text) {
                                Ok(WsClientFrame::Auth { token }) => {
                                    if inner.state.token_store.verify_bearer(&token) {
                                        break true;
                                    }
                                    send_auth_error_and_close(&mut ws_tx, "Invalid bearer token")
                                        .await;
                                    return;
                                }
                                Ok(_) => {
                                    send_auth_error_and_close(
                                        &mut ws_tx,
                                        "Authentication required before sending frames",
                                    )
                                    .await;
                                    return;
                                }
                                Err(reason) => {
                                    send_auth_error_and_close(&mut ws_tx, reason).await;
                                    return;
                                }
                            },
                            Err(_) => {
                                send_auth_error_and_close(
                                    &mut ws_tx,
                                    "Malformed JSON frame before authentication",
                                )
                                .await;
                                return;
                            }
                        }
                    }
                }
            };

            if !authed
                || !send_control_frame(
                    &mut ws_tx,
                    &WsServerControlFrame::AuthOk {
                        daemon_instance_id: daemon_instance_id.clone(),
                    },
                )
                .await
            {
                return;
            }
        }
    }

    let (client_id, outbound_tx, mut outbound_rx) = inner.register_client();
    let _guard = ClientGuard {
        inner: Arc::clone(&inner),
        client_id,
    };

    loop {
        tokio::select! {
            _ = wait_for_shutdown(&mut shutdown_rx) => {
                let _ = ws_tx.send(Message::Close(None)).await;
                let _ = ws_tx.flush().await;
                break;
            }
            maybe_frame = outbound_rx.recv() => {
                let Some(frame) = maybe_frame else {
                    break;
                };
                if !send_control_frame(&mut ws_tx, &frame).await {
                    break;
                }
            }
            incoming = ws_rx.next() => {
                match incoming {
                    None | Some(Err(_)) | Some(Ok(Message::Close(_))) => break,
                    Some(Ok(Message::Ping(payload))) => {
                        if ws_tx.send(Message::Pong(payload)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(Message::Pong(_))) => {}
                    Some(Ok(Message::Text(text))) => {
                        if !handle_authenticated_text(
                            &inner,
                            client_id,
                            &outbound_tx,
                            &mut ws_tx,
                            &text,
                        ).await {
                            break;
                        }
                    }
                    Some(Ok(Message::Binary(bytes))) => {
                        if bytes.len() <= MAX_WS_MESSAGE_BYTES
                            && let Ok(text) = std::str::from_utf8(&bytes)
                            && !handle_authenticated_text(
                                &inner,
                                client_id,
                                &outbound_tx,
                                &mut ws_tx,
                                text,
                            )
                            .await
                        {
                            break;
                        }
                    }
                }
            }
        }
    }
}

async fn handle_authenticated_text(
    inner: &WsHubInner,
    client_id: u64,
    outbound_tx: &mpsc::Sender<WsServerControlFrame>,
    ws_tx: &mut SplitSink<WebSocket, Message>,
    text: &str,
) -> bool {
    if text.len() > MAX_WS_MESSAGE_BYTES {
        return true;
    }
    let Ok(frame) = serde_json::from_str::<WsClientFrame>(text) else {
        // Post-auth malformed or legacy (e.g. `afterSeq`) frames are ignored fail-safe without
        // panicking or crashing the hub.
        return true;
    };

    match frame {
        WsClientFrame::Auth { token } => {
            if inner.state.token_store.verify_bearer(&token) {
                let _ = outbound_tx.try_send(WsServerControlFrame::AuthOk {
                    daemon_instance_id: inner.state.daemon_instance_id.clone(),
                });
                true
            } else {
                send_auth_error_and_close(ws_tx, "Invalid bearer token").await;
                false
            }
        }
        WsClientFrame::Subscribe {
            channel,
            last_seq,
            daemon_instance_id,
        } => {
            inner.subscribe(client_id, channel, last_seq, daemon_instance_id);
            true
        }
        WsClientFrame::Unsubscribe { channel } => {
            inner.unsubscribe(client_id, channel);
            true
        }
        WsClientFrame::Ping { timestamp } => {
            let _ = outbound_tx.try_send(WsServerControlFrame::Pong {
                timestamp: timestamp.unwrap_or_else(now_utc_iso8601),
            });
            true
        }
    }
}

fn parse_client_frame(raw: &str) -> Result<WsClientFrame, &'static str> {
    if raw.len() > MAX_WS_MESSAGE_BYTES {
        return Err("Frame exceeds maximum allowed size");
    }
    serde_json::from_str::<WsClientFrame>(raw).map_err(|_| "Invalid frame before authentication")
}

async fn send_control_frame(
    ws_tx: &mut SplitSink<WebSocket, Message>,
    frame: &WsServerControlFrame,
) -> bool {
    let Ok(serialized) = serde_json::to_string(frame) else {
        return false;
    };
    ws_tx.send(Message::Text(serialized.into())).await.is_ok()
}

async fn send_auth_error_and_close(ws_tx: &mut SplitSink<WebSocket, Message>, message: &str) {
    let frame = WsServerControlFrame::AuthError {
        error: DomainErrorEnvelope {
            code: ErrorCode::Unauthorized,
            message: message.to_owned(),
            retryable: false,
            details: None,
        },
    };
    let _ = send_control_frame(ws_tx, &frame).await;
    let _ = ws_tx
        .send(Message::Close(Some(CloseFrame {
            code: AUTH_ERROR_CLOSE_CODE,
            reason: ws::Utf8Bytes::from_static("Unauthorized"),
        })))
        .await;
    let _ = ws_tx.flush().await;
    let _ = ws_tx.close().await;
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn thread_event_type_str_matches_serialized_contract_variants() {
        let variants = [
            ThreadEventType::TurnStarted,
            ThreadEventType::TextDelta,
            ThreadEventType::ThinkingDelta,
            ThreadEventType::ToolCall,
            ThreadEventType::ToolResult,
            ThreadEventType::ApprovalRequested,
            ThreadEventType::ApprovalResolved,
            ThreadEventType::TurnCompleted,
            ThreadEventType::TurnFailed,
        ];
        for variant in variants {
            let serialized = serde_json::to_string(&variant).unwrap();
            assert_eq!(serialized, format!("\"{}\"", variant.as_str()));
        }
    }

    #[test]
    fn parse_client_frame_rejects_oversized_payloads_before_json_deserialization() {
        let valid = r#"{"type":"auth","token":"secret"}"#;
        assert!(matches!(
            parse_client_frame(valid),
            Ok(WsClientFrame::Auth { token }) if token == "secret"
        ));

        let padding = " ".repeat(65 * 1024);
        let oversized = format!(r#"{padding}{{"type":"auth","token":"secret"}}"#);
        assert!(
            matches!(
                parse_client_frame(&oversized),
                Err("Frame exceeds maximum allowed size")
            ),
            "oversized frame (> 64 KiB) must be rejected before JSON deserialization"
        );
    }

    #[tokio::test]
    async fn host_status_heartbeat_publishes_advancing_snapshots_and_stops_on_shutdown() {
        let temp = tempfile::tempdir().unwrap();
        let (storage, _report) = crate::storage::StorageClient::open(
            crate::storage::StorageOpenOptions::file(temp.path().join("maltor.sqlite")),
        )
        .await
        .unwrap();
        let daemon_instance_id = DaemonInstanceId::new(Uuid::new_v4().to_string()).unwrap();
        let registry = crate::ProcessRegistry::new();
        let spawner = Arc::new(crate::spawner::RegistryAgentSpawner::new(registry.clone()));
        let domains =
            crate::domains::DomainServices::new(crate::domains::DomainServicesConfig::new(
                daemon_instance_id.clone(),
                storage.clone(),
                spawner,
                Arc::new(crate::transport::host::EnvAgentLaunchResolver),
            ));
        let pty_pool = crate::pty::PtyPool::new(crate::pty::PtyPoolOptions::default());
        let token_store = Arc::new(
            crate::runtime::TokenStore::new(Some("heartbeat-test-token".to_owned())).unwrap(),
        );
        let origin_host_policy = Arc::new(
            crate::runtime::OriginHostPolicy::for_bind(
                "127.0.0.1",
                0,
                crate::runtime::DaemonEnvMode::Test,
                Vec::new(),
            )
            .unwrap(),
        );
        let state = MaltordState::new(
            daemon_instance_id,
            domains,
            pty_pool,
            registry,
            token_store,
            origin_host_policy,
            maltor_contract::rpc::system::SystemCapabilities {
                acp_v1: true,
                mcp_streamable_http: true,
                pty: true,
                web_static: false,
            },
        );
        let (_router, hub) = build_ws_router_with_hub(state);

        // Zero duration must be clamped safely (no busy spin) and still advance heartbeats.
        hub.spawn_host_status_heartbeat(Duration::ZERO);
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut latest = 0;
        while Instant::now() < deadline {
            latest = hub.inner.hub_state.lock().unwrap().channels
                [channel_index(WsChannel::HostStatus)]
            .latest_seq;
            if latest >= 2 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert!(
            latest >= 2,
            "expected periodic host.status heartbeats to advance latest_seq >= 2, got {latest}"
        );

        hub.shutdown();
        // Wait for shutdown signal to be delivered to the spawned heartbeat task, then confirm no
        // further heartbeat snapshots are published across a full clamped cadence window (50ms).
        let mut shutdown_check = hub.subscribe_shutdown();
        tokio::time::timeout(
            Duration::from_secs(1),
            shutdown_check.wait_for(|stopped| *stopped),
        )
        .await
        .expect("shutdown signal must propagate promptly")
        .expect("shutdown watch channel must remain open");
        let seq_after_shutdown = hub.inner.hub_state.lock().unwrap().channels
            [channel_index(WsChannel::HostStatus)]
        .latest_seq;
        let _ = tokio::time::timeout(
            MIN_HOST_STATUS_HEARTBEAT_INTERVAL + Duration::from_millis(20),
            async {
                loop {
                    let current = hub.inner.hub_state.lock().unwrap().channels
                        [channel_index(WsChannel::HostStatus)]
                    .latest_seq;
                    if current != seq_after_shutdown {
                        break;
                    }
                    tokio::task::yield_now().await;
                }
            },
        )
        .await;
        let seq_later = hub.inner.hub_state.lock().unwrap().channels
            [channel_index(WsChannel::HostStatus)]
        .latest_seq;
        assert_eq!(
            seq_after_shutdown, seq_later,
            "heartbeat task must stop publishing after WsHub::shutdown()"
        );

        storage.close().await.unwrap();
    }

    #[tokio::test]
    async fn record_channel_lag_emits_replay_too_old_and_clears_stale_ring_entries() {
        let storage = crate::storage::StorageClient::open_in_memory()
            .await
            .unwrap();
        let process_registry = maltor_process::ProcessRegistry::new();
        let spawner = Arc::new(crate::spawner::RegistryAgentSpawner::new(
            process_registry.clone(),
        ));
        let daemon_id = maltor_contract::ids::DaemonInstanceId::new("daemon-lag-test").unwrap();
        let domains =
            crate::domains::DomainServices::new(crate::domains::DomainServicesConfig::new(
                daemon_id.clone(),
                storage.clone(),
                spawner,
                Arc::new(crate::transport::host::EnvAgentLaunchResolver),
            ));
        let state = MaltordState::new(
            daemon_id,
            domains,
            crate::pty::PtyPool::new(crate::pty::PtyPoolOptions::default()),
            process_registry,
            Arc::new(crate::runtime::TokenStore::new(Some("tok-lag-test".to_owned())).unwrap()),
            Arc::new(
                crate::runtime::OriginHostPolicy::for_bind(
                    "127.0.0.1",
                    14310,
                    crate::runtime::DaemonEnvMode::Test,
                    Vec::new(),
                )
                .unwrap(),
            ),
            maltor_contract::rpc::system::SystemCapabilities {
                acp_v1: true,
                mcp_streamable_http: true,
                pty: false,
                web_static: false,
            },
        );
        let (_router, hub) = build_ws_router_with_hub(state);
        let (client_id, _tx, mut rx) = hub.inner.register_client();
        hub.inner
            .subscribe(client_id, WsChannel::HostStatus, None, None);
        // Drain initial ReplayComplete frame before testing lag discontinuity.
        let _ = rx.try_recv();

        let _ = hub.inner.publish(
            WsChannel::HostStatus,
            "host.status".to_owned(),
            json!({"activeRuns": 0, "pendingApprovals": 0, "uptimeMs": 1}),
        );
        let _ = rx.try_recv();

        hub.inner.record_channel_lag(WsChannel::HostStatus, 5);

        let frame = rx.try_recv().expect("expected ReplayTooOld control frame");
        assert!(
            matches!(
                frame,
                WsServerControlFrame::ReplayTooOld {
                    channel: WsChannel::HostStatus,
                    oldest_available_seq: 7,
                    latest_seq: 6
                }
            ),
            "unexpected frame: {frame:?}"
        );
        {
            let guard = hub.inner.hub_state.lock().unwrap();
            assert!(
                guard.channels[channel_index(WsChannel::HostStatus)]
                    .events
                    .is_empty()
            );
        }
        storage.close().await.unwrap();
    }
}
