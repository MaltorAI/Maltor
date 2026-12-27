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

/// Builds the complete `maltord` Axum router composing HTTP `/api/v1/*` + `/healthz` + `/readyz`,
/// multiplexed `/ws`, Streamable HTTP `/mcp`, optional `--web` static serving, and outer
/// `Origin` / `Host` / CORS / `x-request-id` security middleware.
pub fn build_maltord_router(state: MaltordState) -> Result<axum::Router, error::TransportError> {
    let mut router = http::build_api_router(state.clone())
        .merge(ws::build_ws_router(state.clone()))
        .merge(mcp::build_mcp_router(state.clone()));

    if let Some(web_router) = web::build_web_router(&state.web)
        .map_err(|err| error::TransportError::InvalidConfig(err.to_string()))?
    {
        router = router.fallback_service(web_router);
    }

    Ok(http::apply_security_layer(router, state))
}

#[cfg(test)]
mod scaffold_tests {
    #[test]
    fn workspace_scaffold_links_cleanly() {
        let _ = (
            std::any::type_name::<maltor_agents::AgentCapabilities>(),
            std::any::type_name::<maltor_process::ProcessRegistry>(),
            std::any::type_name::<tempfile::TempDir>(),
            std::any::type_name::<tokio_tungstenite::tungstenite::Message>(),
            crate::cli::cli_version(),
        );
    }
}
