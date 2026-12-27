//! Maltor standalone daemon CLI + optional `--web` (`embed-web`) host wrapping `maltor-daemon-core::transport`.

pub mod cli;
pub mod web;

pub use maltor_contract as contract;
pub use maltor_daemon_core as core;
pub use maltor_daemon_core::transport::{error, http, mcp, state, ws};
pub use state::{
    DEFAULT_PTY_COALESCE_WINDOW, DEFAULT_WS_AUTH_TIMEOUT, DEFAULT_WS_RING_CAPACITY, MaltordState,
    WebServeOption,
};

/// Builds the complete `maltord` Axum router alongside its [`ws::WsHub`] handle so callers can
/// explicitly trigger WebSocket shutdown before draining the HTTP listener.
pub fn build_maltord_router_with_ws_hub(
    state: MaltordState,
) -> Result<(axum::Router, std::sync::Arc<ws::WsHub>), error::TransportError> {
    let web_router = web::build_web_router(&state.web)
        .map_err(|err| error::TransportError::InvalidConfig(err.to_string()))?;
    maltor_daemon_core::transport::build_transport_router_with_ws_hub(state, web_router)
}

/// Builds the complete `maltord` Axum router composing HTTP `/api/v1/*` + `/healthz` + `/readyz`,
/// multiplexed `/ws`, Streamable HTTP `/mcp`, optional `--web` static serving, and outer
/// `Origin` / `Host` / CORS / `x-request-id` security middleware.
pub fn build_maltord_router(state: MaltordState) -> Result<axum::Router, error::TransportError> {
    build_maltord_router_with_ws_hub(state).map(|(router, _hub)| router)
}
