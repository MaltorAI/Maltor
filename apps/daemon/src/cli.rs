//! `clap` CLI argument grammar and `--web`-aware `maltord` startup wrapper.

use std::ffi::OsString;
use std::path::PathBuf;

use clap::{Args, Parser, Subcommand};
use maltor_daemon_core::runtime::DaemonEnvMode;
pub use maltor_daemon_core::transport::host::{
    EnvAgentLaunchResolver, MaltordError, MaltordLaunchOptions, RunningMaltord,
    resolve_default_data_dir,
};

use crate::error::TransportError;
use crate::mcp::validate_loopback_mcp_url;
use crate::state::WebServeOption;

/// Returns the crate version string for `maltord`.
#[must_use]
pub fn cli_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[derive(Debug, Parser)]
#[command(
    name = "maltord",
    version,
    about = "Maltor local-first multi-agent orchestration daemon",
    args_conflicts_with_subcommands = true
)]
struct CliArgs {
    #[command(subcommand)]
    command: Option<CliSubcommand>,
    #[command(flatten)]
    start: StartArgs,
}

#[derive(Debug, Subcommand)]
enum CliSubcommand {
    /// Start the maltord HTTP/WS/MCP daemon (default when no subcommand is specified)
    Start(StartArgs),
    /// Bridge stdio newline-delimited JSON-RPC to a loopback Streamable HTTP /mcp endpoint
    #[command(name = "mcp-bridge")]
    McpBridge(McpBridgeArgs),
}

#[derive(Debug, Clone, Args, Default)]
struct StartArgs {
    /// Bind host address (defaults to 127.0.0.1)
    #[arg(long)]
    host: Option<String>,
    /// Bind TCP port (defaults: dev 14310, prod 4310, test 0)
    #[arg(long)]
    port: Option<u16>,
    /// Daemon state directory containing maltor.sqlite, maltord.lock, and runtime.json
    #[arg(long = "data-dir")]
    data_dir: Option<PathBuf>,
    /// Runtime environment mode (development, production, or test)
    #[arg(long = "env", value_parser = parse_env_mode_arg)]
    env: Option<DaemonEnvMode>,
    /// Additional allowed CORS/Origin values (repeatable; merged with MALTOR_ALLOWED_ORIGINS)
    #[arg(long = "allowed-origin", value_name = "ORIGIN")]
    allowed_origins: Vec<String>,
    /// Serve the web workbench from embedded assets/default dist or an explicit directory path
    #[arg(
        long = "web",
        value_name = "PATH",
        num_args = 0..=1,
        default_missing_value = "",
        require_equals = false
    )]
    web: Option<String>,
    /// Exit gracefully when the parent process closes stdin (EOF or pipe error)
    #[arg(long = "parent-stdin-eof")]
    parent_stdin_eof: bool,
    /// Fall back to an ephemeral loopback port (0) if the requested non-zero port is already in use
    #[arg(long = "fallback-ephemeral-port")]
    fallback_ephemeral_port: bool,
    /// Emit a single-line JSON readiness frame (without token) to stdout once runtime.json is written
    #[arg(long = "ready-stdout")]
    ready_stdout: bool,
}

impl StartArgs {
    fn into_cli_options(self) -> StartCliOptions {
        StartCliOptions {
            launch: MaltordLaunchOptions {
                mode: self.env,
                host: self.host,
                port: self.port,
                data_dir: self.data_dir,
                auth_token: None,
                extra_allowed_origins: self.allowed_origins,
                fallback_ephemeral_port: self.fallback_ephemeral_port,
                web: map_web_arg(self.web),
                fallback_router: None,
                launch_resolver: None,
            },
            parent_stdin_eof: self.parent_stdin_eof,
            ready_stdout: self.ready_stdout,
        }
    }
}

#[derive(Debug, Clone, Args)]
struct McpBridgeArgs {
    /// Loopback HTTP MCP endpoint URL (e.g. http://127.0.0.1:4310/mcp)
    #[arg(long, value_parser = parse_loopback_mcp_url_arg)]
    url: String,
    /// Optional Bearer token for authenticating to /mcp
    #[arg(long)]
    token: Option<String>,
}

fn parse_env_mode_arg(raw: &str) -> Result<DaemonEnvMode, String> {
    DaemonEnvMode::from_env_str(raw).map_err(|err| err.to_string())
}

fn parse_loopback_mcp_url_arg(raw: &str) -> Result<String, String> {
    validate_loopback_mcp_url(raw).map_err(|err| err.to_string())?;
    Ok(raw.trim().to_owned())
}

fn map_web_arg(web: Option<String>) -> WebServeOption {
    match web {
        None => WebServeOption::Disabled,
        Some(path) if path.trim().is_empty() => WebServeOption::EmbeddedOrDefault,
        Some(path) => WebServeOption::Directory(PathBuf::from(path)),
    }
}

/// Parsed CLI options for `maltord start`.
#[derive(Debug, Clone)]
pub struct StartCliOptions {
    pub launch: MaltordLaunchOptions,
    pub parent_stdin_eof: bool,
    pub ready_stdout: bool,
}

/// Parsed top-level CLI command for `maltord`.
#[derive(Debug)]
pub enum CliCommand {
    Start(StartCliOptions),
    McpBridge { url: String, token: Option<String> },
}

/// Parses an explicit argument vector (including argv[0]) into a [`CliCommand`].
pub fn parse_cli_args<I, T>(args: I) -> Result<CliCommand, clap::Error>
where
    I: IntoIterator<Item = T>,
    T: Into<OsString> + Clone,
{
    let parsed = CliArgs::try_parse_from(args)?;
    let command = match parsed.command {
        Some(CliSubcommand::Start(start_args)) => CliCommand::Start(start_args.into_cli_options()),
        Some(CliSubcommand::McpBridge(bridge_args)) => CliCommand::McpBridge {
            url: bridge_args.url,
            token: bridge_args.token,
        },
        None => CliCommand::Start(parsed.start.into_cli_options()),
    };
    Ok(command)
}

/// Parses `std::env::args_os()` into a [`CliCommand`].
pub fn parse_cli_from_env() -> Result<CliCommand, clap::Error> {
    parse_cli_args(std::env::args_os())
}

/// Starts a `maltord` daemon instance, attaching the optional `--web` fallback router when
/// configured via [`MaltordLaunchOptions::web`].
pub async fn start_maltord(
    mut options: MaltordLaunchOptions,
) -> Result<RunningMaltord, MaltordError> {
    if options.fallback_router.is_none() {
        options.fallback_router = crate::web::build_web_router(&options.web).map_err(|err| {
            MaltordError::Transport(TransportError::InvalidConfig(err.to_string()))
        })?;
    }
    maltor_daemon_core::transport::host::start_maltord(options).await
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn cli_parses_repeatable_allowed_origin_flags_and_rejects_missing_value() {
        let cases: &[(&[&str], &[&str])] = &[
            (&["maltord", "--port", "0"], &[]),
            (
                &[
                    "maltord",
                    "--allowed-origin",
                    "https://maltor.pages.dev",
                    "--allowed-origin=https://preview.pages.dev",
                ],
                &["https://maltor.pages.dev", "https://preview.pages.dev"],
            ),
            (
                &[
                    "maltord",
                    "start",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    "14310",
                    "--allowed-origin",
                    "https://a.example",
                    "--allowed-origin",
                    "https://b.example",
                ],
                &["https://a.example", "https://b.example"],
            ),
        ];

        for (argv, expected) in cases {
            match parse_cli_args(argv.iter().copied()).expect("valid cli args") {
                CliCommand::Start(opts) => {
                    let expected_vec: Vec<String> =
                        expected.iter().map(|s| (*s).to_owned()).collect();
                    assert_eq!(
                        opts.launch.extra_allowed_origins, expected_vec,
                        "argv={argv:?}"
                    );
                }
                other => panic!("expected Start for {argv:?}, got {other:?}"),
            }
        }

        // Missing value for --allowed-origin must fail closed.
        assert!(parse_cli_args(["maltord", "--allowed-origin"]).is_err());
        assert!(parse_cli_args(["maltord", "start", "--allowed-origin"]).is_err());
    }

    #[test]
    fn cli_parses_sidecar_lifecycle_flags_with_safe_defaults() {
        match parse_cli_args(["maltord", "start", "--port", "0"]).expect("default start args") {
            CliCommand::Start(opts) => {
                assert!(!opts.parent_stdin_eof);
                assert!(!opts.ready_stdout);
                assert!(!opts.launch.fallback_ephemeral_port);
            }
            other => panic!("expected Start, got {other:?}"),
        }

        for argv in [
            vec![
                "maltord",
                "--parent-stdin-eof",
                "--fallback-ephemeral-port",
                "--ready-stdout",
            ],
            vec![
                "maltord",
                "start",
                "--parent-stdin-eof",
                "--fallback-ephemeral-port",
                "--ready-stdout",
            ],
        ] {
            match parse_cli_args(argv.clone()).expect("valid sidecar args") {
                CliCommand::Start(opts) => {
                    assert!(opts.parent_stdin_eof, "argv={argv:?}");
                    assert!(opts.ready_stdout, "argv={argv:?}");
                    assert!(opts.launch.fallback_ephemeral_port, "argv={argv:?}");
                }
                other => panic!("expected Start for {argv:?}, got {other:?}"),
            }
        }
    }
}
