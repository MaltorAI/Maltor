//! Per-socket WebSocket upgrade, authentication handshake, and frame dispatch loop.

use std::sync::Arc;

use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::{State, ws};
use axum::http::{HeaderMap, header};
use axum::response::Response;
use futures::stream::SplitSink;
use futures::{SinkExt, StreamExt};
use maltor_contract::errors::{DomainErrorEnvelope, ErrorCode};
use maltor_contract::events::ws::{WsClientFrame, WsServerControlFrame};
use tokio::sync::{mpsc, watch};
use tokio::time::Instant;

use crate::runtime::extract_bearer_header;
use crate::time::now_utc_iso8601;
use crate::transport::state::MaltordState;

use super::WsRouteState;
use super::hub::{ClientGuard, WsHubInner, wait_for_shutdown};

const AUTH_ERROR_CLOSE_CODE: u16 = 4001;
pub(super) const MAX_WS_MESSAGE_BYTES: usize = 64 * 1024;
const MAX_WS_FRAME_BYTES: usize = 64 * 1024;
const MAX_WS_WRITE_BUFFER_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum UpgradeAuth {
    None,
    Valid,
    Invalid,
}

pub(super) async fn ws_upgrade_handler(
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

pub(super) fn parse_client_frame(raw: &str) -> Result<WsClientFrame, &'static str> {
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
