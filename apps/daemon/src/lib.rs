//! Maltor standalone daemon transport host (`axum` HTTP/WS, `rmcp` `/mcp`, optional `embed-web`).

pub mod cli;
pub mod error;
pub mod http;
pub mod mcp;
pub mod state;
pub mod web;
pub mod ws;

pub use maltor_contract as contract;
pub use maltor_daemon_core as core;
pub use state::{
    DEFAULT_PTY_COALESCE_WINDOW, DEFAULT_WS_AUTH_TIMEOUT, DEFAULT_WS_RING_CAPACITY, MaltordState,
    WebServeOption,
};

/// Builds the complete `maltord` Axum router alongside its [`ws::WsHub`] handle so callers can
/// explicitly trigger WebSocket shutdown before draining the HTTP listener.
pub fn build_maltord_router_with_ws_hub(
    state: MaltordState,
) -> Result<(axum::Router, std::sync::Arc<ws::WsHub>), error::TransportError> {
    let (ws_router, ws_hub) = ws::build_ws_router_with_hub(state.clone());
    let mut router = http::build_api_router(state.clone())
        .merge(ws_router)
        .merge(mcp::build_mcp_router(state.clone()));

    if let Some(web_router) = web::build_web_router(&state.web)
        .map_err(|err| error::TransportError::InvalidConfig(err.to_string()))?
    {
        router = router.fallback_service(web_router);
    }

    Ok((http::apply_security_layer(router, state), ws_hub))
}

/// Builds the complete `maltord` Axum router composing HTTP `/api/v1/*` + `/healthz` + `/readyz`,
/// multiplexed `/ws`, Streamable HTTP `/mcp`, optional `--web` static serving, and outer
/// `Origin` / `Host` / CORS / `x-request-id` security middleware.
pub fn build_maltord_router(state: MaltordState) -> Result<axum::Router, error::TransportError> {
    build_maltord_router_with_ws_hub(state).map(|(router, _hub)| router)
}
