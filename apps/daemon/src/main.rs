//! Standalone `maltord` daemon and `mcp-bridge` binary entrypoint.

use std::process::ExitCode;

use maltord::cli::{CliCommand, parse_cli_from_env, start_maltord};
use maltord::mcp::run_mcp_stdio_bridge;

#[tokio::main]
async fn main() -> ExitCode {
    init_stderr_tracing();

    let command = match parse_cli_from_env() {
        Ok(cmd) => cmd,
        Err(err) => {
            let exit_code = if err.use_stderr() {
                ExitCode::from(2)
            } else {
                ExitCode::SUCCESS
            };
            let _ = err.print();
            return exit_code;
        }
    };

    match command {
        CliCommand::McpBridge { url, token } => {
            let effective_token = token.or_else(|| {
                std::env::var("MALTOR_MCP_TOKEN")
                    .ok()
                    .filter(|val| !val.trim().is_empty())
            });
            if let Err(err) = run_mcp_stdio_bridge(&url, effective_token.as_deref()).await {
                tracing::error!(error = %err, "maltord mcp-bridge failed");
                return ExitCode::FAILURE;
            }
            ExitCode::SUCCESS
        }
        CliCommand::Start(options) => {
            let daemon = match start_maltord(options).await {
                Ok(daemon) => daemon,
                Err(err) => {
                    tracing::error!(error = %err, "maltord failed to start");
                    return ExitCode::FAILURE;
                }
            };

            tracing::info!(
                daemon_instance_id = %daemon.daemon_instance_id(),
                host = daemon.host(),
                port = daemon.port(),
                base_url = daemon.base_url(),
                ws_url = daemon.ws_url(),
                mcp_url = daemon.mcp_url(),
                web_static = daemon.state().capabilities.web_static,
                "maltord started"
            );

            wait_for_shutdown_signal().await;

            let report = daemon.stop().await;
            if !report.all_succeeded() {
                tracing::warn!(steps = ?report.steps, "maltord shutdown completed with step errors");
                return ExitCode::FAILURE;
            }
            tracing::info!("maltord stopped cleanly");
            ExitCode::SUCCESS
        }
    }
}

fn init_stderr_tracing() {
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info"));
    // Always write logs to stderr so `maltord mcp-bridge` stdout remains pure newline-delimited
    // JSON-RPC frames.
    let _ = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(std::io::stderr)
        .try_init();
}

async fn wait_for_shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut sigterm = match signal(SignalKind::terminate()) {
            Ok(sig) => Some(sig),
            Err(err) => {
                tracing::warn!(error = %err, "failed to install SIGTERM handler");
                None
            }
        };
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {
                tracing::info!("received SIGINT");
            }
            _ = async {
                if let Some(sig) = sigterm.as_mut() {
                    let _ = sig.recv().await;
                } else {
                    std::future::pending::<()>().await;
                }
            } => {
                tracing::info!("received SIGTERM");
            }
        }
    }

    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
        tracing::info!("received shutdown signal");
    }
}
