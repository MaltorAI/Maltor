//! Per-`ptyId` chunk coalescing task bridging `PtyPool` output into [`super::hub::WsHubInner`].

use std::collections::BTreeMap;
use std::sync::Weak;
use std::time::Duration;

use maltor_contract::events::ws::{PtyOutputPayload, WsChannel};
use tokio::sync::{broadcast, mpsc, watch};
use tokio::time::Instant;

use crate::pty::PtyDataEvent;

use super::hub::{WsHubInner, wait_for_shutdown};

const MAX_PTY_COALESCE_BYTES: usize = 64 * 1024;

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

pub(super) fn spawn_pty_coalescer(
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
