//! Shared bounded replay ring state and client subscription fan-out for `/ws`.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use maltor_contract::events::ws::{
    HostStatusPayload, WsChannel, WsServerControlFrame, WsServerEventEnvelope,
};
use maltor_contract::ids::{DaemonInstanceId, EventId};
use serde_json::json;
use tokio::sync::{mpsc, watch};
use uuid::Uuid;

use crate::time::{now_unix_ms, now_utc_iso8601};
use crate::transport::state::MaltordState;

pub(super) struct WsHubInner {
    pub(super) state: MaltordState,
    pub(super) ring_capacity: usize,
    pub(super) next_client_id: AtomicU64,
    pub(super) hub_state: Mutex<HubState>,
    pub(super) manual_pty_tx: mpsc::Sender<(String, String)>,
}

pub(super) struct HubState {
    pub(super) channels: [ChannelBuffer; 2],
    pub(super) clients: HashMap<u64, ClientEntry>,
}

pub(super) struct ChannelBuffer {
    pub(super) latest_seq: u64,
    pub(super) events: VecDeque<WsServerEventEnvelope>,
}

impl ChannelBuffer {
    pub(super) fn new(capacity: usize) -> Self {
        Self {
            latest_seq: 0,
            events: VecDeque::with_capacity(capacity.min(1024)),
        }
    }
}

pub(super) struct ClientEntry {
    pub(super) subscriptions: [bool; 2],
    pub(super) tx: mpsc::Sender<WsServerControlFrame>,
}

pub(super) struct ClientGuard {
    pub(super) inner: Arc<WsHubInner>,
    pub(super) client_id: u64,
}

impl Drop for ClientGuard {
    fn drop(&mut self) {
        self.inner.unregister_client(self.client_id);
    }
}

pub(super) const fn channel_index(channel: WsChannel) -> usize {
    match channel {
        WsChannel::HostStatus => 0,
        WsChannel::PtyOutput => 1,
    }
}

pub(super) async fn wait_for_shutdown(rx: &mut watch::Receiver<bool>) {
    if *rx.borrow() {
        return;
    }
    let _ = rx.wait_for(|stopped| *stopped).await;
}

impl WsHubInner {
    pub(super) async fn publish_host_status_snapshot(&self) -> WsServerEventEnvelope {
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

    pub(super) fn publish(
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

    pub(super) fn record_channel_lag(&self, channel: WsChannel, skipped: u64) {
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

    pub(super) fn register_client(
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

    pub(super) fn unregister_client(&self, client_id: u64) {
        let mut guard = self
            .hub_state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.clients.remove(&client_id);
    }

    pub(super) fn subscribe(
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

    pub(super) fn unsubscribe(&self, client_id: u64, channel: WsChannel) {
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
