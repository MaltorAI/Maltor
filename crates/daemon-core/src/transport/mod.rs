//! Reusable loopback HTTP/WS/MCP transport router and headless daemon lifecycle host.

pub mod error;
pub mod host;
pub mod http;
pub(crate) mod loopback_http1;
pub mod mcp;
pub mod state;
pub mod ws;

use std::sync::Arc;

pub use error::{TransportError, error_code_status};
pub use host::{
    DEFAULT_EXTERNAL_PROBE_TIMEOUT, EnvAgentLaunchResolver, LocalDaemonAttachOptions, MaltordError,
    MaltordLaunchOptions, ManagedDaemonOwnership, ManagedLocalDaemon, RunningMaltord,
    attach_or_start_local_daemon, probe_external_daemon, resolve_default_data_dir, start_maltord,
};
pub use state::{
    DEFAULT_PTY_COALESCE_WINDOW, DEFAULT_WS_AUTH_TIMEOUT, DEFAULT_WS_RING_CAPACITY, MaltordState,
    WebServeOption,
};

/// Builds the complete daemon transport Axum router (HTTP `/api/v1/*` + `/healthz` + `/readyz`,
/// multiplexed `/ws`, Streamable HTTP `/mcp`, optional fallback router such as `--web`, and outer
/// `Origin` / `Host` / CORS / `x-request-id` security middleware) alongside its [`ws::WsHub`]
/// handle so callers can explicitly trigger WebSocket shutdown before draining the HTTP listener.
pub fn build_transport_router_with_ws_hub(
    state: MaltordState,
    fallback_router: Option<axum::Router>,
) -> Result<(axum::Router, Arc<ws::WsHub>), TransportError> {
    let (ws_router, ws_hub) = ws::build_ws_router_with_hub(state.clone());
    let mut router = http::build_api_router(state.clone())
        .merge(ws_router)
        .merge(mcp::build_mcp_router(state.clone()));

    if let Some(fallback) = fallback_router {
        router = router.fallback_service(fallback);
    }

    Ok((http::apply_security_layer(router, state), ws_hub))
}

/// Builds the complete daemon transport Axum router without returning the [`ws::WsHub`] handle.
pub fn build_transport_router(
    state: MaltordState,
    fallback_router: Option<axum::Router>,
) -> Result<axum::Router, TransportError> {
    build_transport_router_with_ws_hub(state, fallback_router).map(|(router, _hub)| router)
}
