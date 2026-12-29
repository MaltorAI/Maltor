//! Standalone `maltord` daemon and `mcp-bridge` binary entrypoint.

use std::process::ExitCode;

use maltord::cli::{CliCommand, RunningMaltord, parse_cli_from_env, start_maltord};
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
        CliCommand::McpBridge { url } => {
            let effective_token = std::env::var("MALTOR_MCP_TOKEN")
                .ok()
                .filter(|val| !val.trim().is_empty());
            if let Err(err) = run_mcp_stdio_bridge(&url, effective_token.as_deref()).await {
                tracing::error!(error = %err, "maltord mcp-bridge failed");
                return ExitCode::FAILURE;
            }
            ExitCode::SUCCESS
        }
        CliCommand::Start(options) => {
            let daemon = match start_maltord(options.launch).await {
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

            let stdin_eof_rx = if options.parent_stdin_eof {
                if let Err(err) = maltor_daemon_core::runtime::install_parent_death_signal() {
                    tracing::warn!(
                        error = %err,
                        "failed to install OS parent-death signal; relying on stdin EOF watcher"
                    );
                }
                match spawn_parent_stdin_eof_watcher() {
                    Ok(rx) => Some(rx),
                    Err(err) => {
                        tracing::error!(error = %err, "failed to spawn parent stdin EOF watcher thread");
                        let _ = daemon.stop().await;
                        return ExitCode::FAILURE;
                    }
                }
            } else {
                None
            };

            if options.ready_stdout
                && let Err(err) = emit_ready_stdout(&daemon)
            {
                tracing::error!(error = %err, "failed to write maltord:ready frame to stdout");
                let _ = daemon.stop().await;
                return ExitCode::FAILURE;
            }

            wait_for_shutdown_signal(stdin_eof_rx).await;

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
    // Always write logs to stderr so `maltord mcp-bridge` and `--ready-stdout` keep stdout
    // strictly reserved for machine-readable protocol frames.
    let _ = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(std::io::stderr)
        .try_init();
}

fn emit_ready_stdout(daemon: &RunningMaltord) -> std::io::Result<()> {
    use std::io::Write;
    let line = format_ready_stdout_line(daemon)?;
    let mut stdout = std::io::stdout().lock();
    stdout.write_all(line.as_bytes())?;
    stdout.write_all(b"\n")?;
    stdout.flush()
}

fn format_ready_stdout_line(daemon: &RunningMaltord) -> std::io::Result<String> {
    let runtime_file = daemon.runtime_json_path().to_string_lossy();
    // Deliberately omit `token`: callers read the bearer token from the 0600 `runtimeFile`.
    let frame = serde_json::json!({
        "type": "maltord:ready",
        "host": daemon.host(),
        "port": daemon.port(),
        "baseUrl": daemon.base_url(),
        "wsUrl": daemon.ws_url(),
        "mcpUrl": daemon.mcp_url(),
        "daemonInstanceId": daemon.daemon_instance_id().as_str(),
        "runtimeFile": runtime_file,
    });
    serde_json::to_string(&frame).map_err(std::io::Error::other)
}

fn spawn_parent_stdin_eof_watcher() -> std::io::Result<tokio::sync::oneshot::Receiver<()>> {
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    // Dedicated OS thread so blocking stdin reads never occupy Tokio worker threads.
    std::thread::Builder::new()
        .name("maltord-stdin-eof".into())
        .spawn(move || {
            use std::io::Read;
            let mut stdin = std::io::stdin().lock();
            let mut buf = [0u8; 256];
            loop {
                match stdin.read(&mut buf) {
                    Ok(0) => {
                        let _ = tx.send(());
                        break;
                    }
                    Ok(_) => continue,
                    Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => {
                        let _ = tx.send(());
                        break;
                    }
                }
            }
        })?;
    Ok(rx)
}

async fn wait_for_shutdown_signal(mut stdin_eof_rx: Option<tokio::sync::oneshot::Receiver<()>>) {
    let stdin_eof = async {
        if let Some(rx) = stdin_eof_rx.take()
            && rx.await.is_ok()
        {
            return;
        }
        std::future::pending::<()>().await;
    };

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
            _ = stdin_eof => {
                tracing::info!("parent stdin closed (EOF); shutting down");
            }
        }
    }

    #[cfg(not(unix))]
    {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {
                tracing::info!("received shutdown signal");
            }
            _ = stdin_eof => {
                tracing::info!("parent stdin closed (EOF); shutting down");
            }
        }
    }
}
