//! Multiplexed WebSocket transport router, hub facade, and domain event bridge.

mod hub;
mod pty_coalescer;
mod session;

use std::collections::HashMap;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use axum::Router;
use axum::routing::get;
#[cfg(test)]
use maltor_contract::events::thread::ThreadEventType;
use maltor_contract::events::ws::{WsChannel, WsServerEventEnvelope};
use serde_json::json;
use tokio::sync::{broadcast, mpsc, watch};

use crate::domains::DomainBroadcastEvent;
use crate::transport::state::MaltordState;

#[cfg(test)]
use hub::channel_index;
use hub::{ChannelBuffer, HubState, WsHubInner, wait_for_shutdown};
use pty_coalescer::spawn_pty_coalescer;
#[cfg(test)]
use session::parse_client_frame;
use session::ws_upgrade_handler;

const MANUAL_PTY_CHANNEL_CAPACITY: usize = 1024;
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

    pub(super) fn subscribe_shutdown(&self) -> watch::Receiver<bool> {
        self.shutdown_tx.subscribe()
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

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::time::Instant;

    use maltor_contract::events::ws::{WsClientFrame, WsServerControlFrame};
    use maltor_contract::ids::DaemonInstanceId;
    use uuid::Uuid;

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
