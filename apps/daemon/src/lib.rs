//! Maltor standalone daemon transport host (`axum` HTTP/WS, `rmcp` `/mcp`, optional `embed-web`).

pub use maltor_contract as contract;
pub use maltor_daemon_core as core;

#[cfg(feature = "embed-web")]
#[must_use]
pub fn embed_web_enabled() -> bool {
    let _ = (
        std::any::type_name::<mime_guess::Mime>(),
        std::any::type_name::<rust_embed::EmbeddedFile>(),
    );
    true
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
        );
    }
}
