//! Streamable HTTP `/mcp` server (`rmcp` 3.17) and loopback stdio-to-HTTP `mcp-bridge`.

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::header::{AUTHORIZATION, HeaderName};
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use maltor_contract::ids::DaemonInstanceId;
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{CallToolResult, ContentBlock, Implementation, ServerCapabilities, ServerConfig};
use rmcp::schemars;
use rmcp::transport::streamable_http_server::{
    StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
};
use rmcp::{ErrorData as McpError, ServerHandler, tool, tool_handler, tool_router};
use serde::Deserialize;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};

use crate::runtime::extract_bearer_header;
use crate::time::now_utc_iso8601;
use crate::transport::error::TransportError;
use crate::transport::http::{apply_cors_headers, extract_single_header_str, validate_host_origin};
use crate::transport::loopback_http1::{
    LoopbackHttp1Error, LoopbackHttp1Request, classify_loopback_host, send_loopback_http1,
};
use crate::transport::state::MaltordState;

/// Maximum incoming JSON-RPC line length accepted by `mcp-bridge` (4 MiB).
pub const MAX_MCP_LINE_BYTES: usize = 4 * 1024 * 1024;
const MAX_HTTP_HEADER_BYTES: usize = 64 * 1024;
const MAX_HTTP_RESPONSE_BYTES: usize = 16 * 1024 * 1024;
const BRIDGE_IO_TIMEOUT: Duration = Duration::from_secs(30);

const MCP_CORS_ALLOW_METHODS: &str = "GET, POST, DELETE, OPTIONS";
const MCP_CORS_ALLOW_HEADERS: &str = "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID, X-Request-Id";

/// Returns the canonical numeric loopback MCP endpoint URL (`http://127.0.0.1:<port>/mcp`).
///
/// Advertising numeric `127.0.0.1` avoids DNS/IPv6 `localhost` resolution mismatches in agent
/// subprocesses and sandboxed runtimes.
#[must_use]
pub fn numeric_loopback_mcp_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}/mcp")
}

/// Parameters for the built-in `ping` MCP liveness tool.
#[derive(Debug, Default, Deserialize, schemars::JsonSchema)]
pub struct PingToolParams {
    #[schemars(description = "Optional message to echo in the pong payload")]
    pub message: Option<String>,
}

/// Official `rmcp` server handler exposed at `/mcp`.
#[derive(Debug, Clone)]
pub struct MaltorMcpServer {
    daemon_instance_id: DaemonInstanceId,
    tool_router: ToolRouter<Self>,
}

impl MaltorMcpServer {
    #[must_use]
    pub fn new(daemon_instance_id: DaemonInstanceId) -> Self {
        Self {
            daemon_instance_id,
            tool_router: Self::tool_router(),
        }
    }
}

#[tool_router(router = tool_router)]
impl MaltorMcpServer {
    #[tool(
        name = "ping",
        description = "Check liveness of the maltord MCP server"
    )]
    async fn ping(
        &self,
        Parameters(params): Parameters<PingToolParams>,
    ) -> Result<CallToolResult, McpError> {
        let (message, reply) = match params.message {
            Some(msg) if !msg.is_empty() => (msg.clone(), format!("pong: {msg}")),
            _ => ("pong".to_owned(), "pong".to_owned()),
        };
        let payload = serde_json::json!({
            "pong": true,
            "daemonInstanceId": self.daemon_instance_id.as_str(),
            "message": message,
            "reply": reply,
            "timestamp": now_utc_iso8601(),
        });
        let text = serde_json::to_string(&payload).map_err(|err| {
            McpError::internal_error(format!("failed to serialize ping response: {err}"), None)
        })?;
        Ok(CallToolResult::success(vec![ContentBlock::text(text)]))
    }
}

#[tool_handler(router = self.tool_router)]
impl ServerHandler for MaltorMcpServer {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("maltord", env!("CARGO_PKG_VERSION")))
    }
}

#[derive(Clone)]
struct McpRouteState {
    daemon: MaltordState,
    service: StreamableHttpService<MaltorMcpServer, LocalSessionManager>,
}

/// Builds the `/mcp` Axum router backed by `rmcp`'s Streamable HTTP service and protected by
/// `OriginHostPolicy` + primary/per-session Bearer authentication.
pub fn build_mcp_router(state: MaltordState) -> Router {
    let instance_id = state.daemon_instance_id.clone();
    // SECURITY INVARIANT: `rmcp`'s built-in host/origin checks are disabled ONLY because
    // `handle_mcp_request` unconditionally executes `validate_host_origin` before delegating
    // to `mcp.service`, and `build_transport_router_with_ws_hub` also wraps `/mcp` in
    // `apply_security_layer`. Never mount `StreamableHttpService` directly without that guard.
    let config = StreamableHttpServerConfig::default()
        .with_legacy_session_mode(false)
        .with_json_response(true)
        .with_sse_keep_alive(None)
        .disable_allowed_hosts()
        .disable_allowed_origins();

    let service = StreamableHttpService::new(
        move || Ok(MaltorMcpServer::new(instance_id.clone())),
        Arc::new(LocalSessionManager::default()),
        config,
    );

    let route_state = McpRouteState {
        daemon: state,
        service,
    };

    Router::new()
        .route("/mcp", any(handle_mcp_request))
        .with_state(route_state)
}

async fn handle_mcp_request(State(mcp): State<McpRouteState>, request: Request) -> Response {
    let allowed_origin =
        match validate_host_origin(request.headers(), &mcp.daemon.origin_host_policy) {
            Ok(origin) => origin,
            Err(err) => return err.into_response(),
        };

    if request.method() == Method::OPTIONS {
        let mut response = StatusCode::NO_CONTENT.into_response();
        apply_cors_headers(
            response.headers_mut(),
            allowed_origin.as_deref(),
            MCP_CORS_ALLOW_METHODS,
            MCP_CORS_ALLOW_HEADERS,
        );
        return response;
    }

    let auth_header = match extract_single_header_str(request.headers(), &AUTHORIZATION) {
        Ok(val) => val,
        Err(()) => {
            let mut response =
                TransportError::unauthorized("Malformed or duplicate Authorization header")
                    .into_response();
            apply_cors_headers(
                response.headers_mut(),
                allowed_origin.as_deref(),
                MCP_CORS_ALLOW_METHODS,
                MCP_CORS_ALLOW_HEADERS,
            );
            return response;
        }
    };
    let authorized = extract_bearer_header(auth_header)
        .is_some_and(|token| mcp.daemon.token_store.verify_mcp_or_primary(token));
    if !authorized {
        let mut response =
            TransportError::unauthorized("Missing or invalid MCP bearer token").into_response();
        apply_cors_headers(
            response.headers_mut(),
            allowed_origin.as_deref(),
            MCP_CORS_ALLOW_METHODS,
            MCP_CORS_ALLOW_HEADERS,
        );
        return response;
    }

    let raw_response = mcp.service.handle(request).await;
    let mut response = raw_response.map(Body::new);
    apply_cors_headers(
        response.headers_mut(),
        allowed_origin.as_deref(),
        MCP_CORS_ALLOW_METHODS,
        MCP_CORS_ALLOW_HEADERS,
    );
    response
}

/// Errors returned by the stdio-to-HTTP `mcp-bridge` transport.
#[derive(Debug, thiserror::Error)]
pub enum McpBridgeError {
    #[error("invalid loopback MCP URL '{url}': {reason}")]
    InvalidUrl { url: String, reason: String },
    #[error("invalid bearer token: header control characters are forbidden")]
    InvalidToken,
    #[error("JSON-RPC frame exceeds maximum size of {limit} bytes")]
    FrameTooLarge { limit: usize },
    #[error("invalid UTF-8 in JSON-RPC stdio stream: {0}")]
    InvalidUtf8(String),
    #[error("HTTP bridge I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("HTTP bridge request timed out")]
    Timeout,
    #[error("malformed HTTP response from MCP endpoint: {0}")]
    MalformedHttpResponse(String),
    #[error("MCP endpoint returned HTTP {status}: {body}")]
    HttpStatus { status: u16, body: String },
}

/// Validated numeric/loopback HTTP endpoint parsed from `--url`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LoopbackMcpEndpoint {
    pub connect_host: String,
    pub host_header: String,
    pub port: u16,
    pub request_target: String,
}

/// Strictly validates that `raw` is a loopback `http://` URL (`127.0.0.1`, `localhost`, or
/// `[::1]`) with an explicit non-zero port and no credentials or control characters.
pub fn validate_loopback_mcp_url(raw: &str) -> Result<LoopbackMcpEndpoint, McpBridgeError> {
    let trimmed = raw.trim();
    let invalid = |reason: &str| McpBridgeError::InvalidUrl {
        url: raw.to_owned(),
        reason: reason.to_owned(),
    };

    if trimmed.is_empty() {
        return Err(invalid("URL must not be empty"));
    }
    if trimmed
        .bytes()
        .any(|b| b.is_ascii_control() || b.is_ascii_whitespace())
    {
        return Err(invalid("URL must not contain whitespace or control chars"));
    }
    if trimmed.contains('#') {
        return Err(invalid("URL must not contain a fragment"));
    }

    let Some(rest) = trimmed.strip_prefix("http://") else {
        return Err(invalid("scheme must be plain http:// on loopback"));
    };

    let (authority, request_target) = match rest.find(['/', '?']) {
        Some(idx) => {
            let (auth, tail) = rest.split_at(idx);
            let target = if tail.starts_with('?') {
                format!("/{tail}")
            } else {
                tail.to_owned()
            };
            (auth, target)
        }
        None => (rest, "/".to_owned()),
    };

    if authority.is_empty() {
        return Err(invalid("missing authority"));
    }
    if authority.contains('@') {
        return Err(invalid("userinfo credentials are forbidden in MCP URL"));
    }

    let (connect_host, host_display, port_str) =
        if let Some(after_bracket) = authority.strip_prefix('[') {
            let Some((ipv6, remainder)) = after_bracket.split_once(']') else {
                return Err(invalid("unterminated IPv6 host bracket"));
            };
            if ipv6 != "::1" {
                return Err(invalid(
                    "only loopback hosts (127.0.0.1, localhost, [::1]) are permitted",
                ));
            }
            let Some(port_str) = remainder.strip_prefix(':') else {
                return Err(invalid("explicit loopback port is required"));
            };
            ("::1".to_owned(), "[::1]".to_owned(), port_str)
        } else {
            let Some((host, port_str)) = authority.rsplit_once(':') else {
                return Err(invalid("explicit loopback port is required"));
            };
            let Some((connect_host, host_display)) = classify_loopback_host(host) else {
                return Err(invalid(
                    "only loopback hosts (127.0.0.1, localhost, [::1]) are permitted",
                ));
            };
            if host_display == "[::1]" {
                return Err(invalid("IPv6 loopback host must be bracketed as [::1]"));
            }
            (connect_host.to_owned(), host_display.to_owned(), port_str)
        };

    if port_str.is_empty() || !port_str.bytes().all(|b| b.is_ascii_digit()) {
        return Err(invalid("port must be a numeric TCP port"));
    }
    let port: u16 = port_str
        .parse()
        .map_err(|_| invalid("port out of 1..=65535 range"))?;
    if port == 0 {
        return Err(invalid("port must be non-zero"));
    }

    Ok(LoopbackMcpEndpoint {
        connect_host,
        host_header: format!("{host_display}:{port}"),
        port,
        request_target,
    })
}

/// Runs the stdio-to-HTTP MCP bridge on the current process's stdin/stdout.
pub async fn run_mcp_stdio_bridge(
    url: &str,
    bearer_token: Option<&str>,
) -> Result<(), McpBridgeError> {
    let stdin = tokio::io::stdin();
    let stdout = tokio::io::stdout();
    bridge_mcp_streams(stdin, stdout, url, bearer_token).await
}

/// Bridges newline-delimited JSON-RPC frames from `reader` to a loopback Streamable HTTP MCP
/// endpoint via HTTP/1.1 `POST`, writing each JSON-RPC response line to `writer`.
pub async fn bridge_mcp_streams<R, W>(
    reader: R,
    mut writer: W,
    url: &str,
    bearer_token: Option<&str>,
) -> Result<(), McpBridgeError>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    let endpoint = validate_loopback_mcp_url(url)?;
    if let Some(token) = bearer_token
        && token.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
    {
        return Err(McpBridgeError::InvalidToken);
    }

    let mut buf_reader = BufReader::new(reader);
    let mut line_buf = Vec::new();
    let mut session_id: Option<String> = None;

    loop {
        line_buf.clear();
        let has_frame =
            read_bounded_lf_line(&mut buf_reader, &mut line_buf, MAX_MCP_LINE_BYTES).await?;
        if !has_frame {
            break;
        }

        if line_buf.last() == Some(&b'\r') {
            line_buf.pop();
        }
        let frame = std::str::from_utf8(&line_buf)
            .map_err(|err| McpBridgeError::InvalidUtf8(err.to_string()))?;
        if frame.trim().is_empty() {
            continue;
        }

        let http_resp = post_jsonrpc_http1(
            &endpoint,
            frame.as_bytes(),
            bearer_token,
            session_id.as_deref(),
        )
        .await?;

        if let Some(new_session_id) = http_resp.session_id
            && !new_session_id.bytes().any(|b| b == b'\r' || b == b'\n')
        {
            session_id = Some(new_session_id);
        }

        if http_resp.status == 202 || http_resp.status == 204 || http_resp.body.is_empty() {
            continue;
        }
        if http_resp.status >= 400 {
            let body_preview = String::from_utf8_lossy(&http_resp.body).into_owned();
            return Err(McpBridgeError::HttpStatus {
                status: http_resp.status,
                body: body_preview,
            });
        }

        let is_sse = http_resp
            .content_type
            .as_deref()
            .is_some_and(|ct| ct.to_ascii_lowercase().contains("text/event-stream"));
        let frames = if is_sse {
            extract_sse_jsonrpc_frames(&http_resp.body)?
        } else {
            extract_json_body_frame(&http_resp.body)?
        };

        for out_line in frames {
            writer.write_all(out_line.as_bytes()).await?;
            writer.write_all(b"\n").await?;
            writer.flush().await?;
        }
    }

    Ok(())
}

/// Reads a single frame terminated strictly by `\n` (`0x0A`) or EOF, preserving `U+2028`/`U+2029`
/// and enforcing `max_bytes` before allocation grows unbounded.
async fn read_bounded_lf_line<R>(
    reader: &mut BufReader<R>,
    out: &mut Vec<u8>,
    max_bytes: usize,
) -> Result<bool, McpBridgeError>
where
    R: AsyncRead + Unpin,
{
    loop {
        let available = reader.fill_buf().await?;
        if available.is_empty() {
            return Ok(!out.is_empty());
        }
        if let Some(lf_pos) = available.iter().position(|&b| b == b'\n') {
            if out.len().saturating_add(lf_pos) > max_bytes {
                return Err(McpBridgeError::FrameTooLarge { limit: max_bytes });
            }
            out.extend_from_slice(&available[..lf_pos]);
            reader.consume(lf_pos + 1);
            return Ok(true);
        }
        let chunk_len = available.len();
        if out.len().saturating_add(chunk_len) > max_bytes {
            return Err(McpBridgeError::FrameTooLarge { limit: max_bytes });
        }
        out.extend_from_slice(available);
        reader.consume(chunk_len);
    }
}

struct BridgeHttpResponse {
    status: u16,
    content_type: Option<String>,
    session_id: Option<String>,
    body: Vec<u8>,
}

async fn post_jsonrpc_http1(
    endpoint: &LoopbackMcpEndpoint,
    body: &[u8],
    bearer_token: Option<&str>,
    session_id: Option<&str>,
) -> Result<BridgeHttpResponse, McpBridgeError> {
    let mut headers = vec![
        ("Content-Type", "application/json"),
        ("Accept", "application/json, text/event-stream"),
    ];
    let auth_value = bearer_token.map(|token| format!("Bearer {token}"));
    if let Some(auth) = auth_value.as_deref() {
        headers.push(("Authorization", auth));
    }
    if let Some(sid) = session_id {
        headers.push(("Mcp-Session-Id", sid));
    }

    let req = LoopbackHttp1Request {
        connect_host: &endpoint.connect_host,
        port: endpoint.port,
        method: "POST",
        target: &endpoint.request_target,
        host_header: &endpoint.host_header,
        headers: &headers,
        body,
        max_header_bytes: MAX_HTTP_HEADER_BYTES,
        max_body_bytes: MAX_HTTP_RESPONSE_BYTES,
        timeout: BRIDGE_IO_TIMEOUT,
    };

    let resp = send_loopback_http1(&req).await.map_err(|err| match err {
        LoopbackHttp1Error::NonLoopbackHost(host) => McpBridgeError::InvalidUrl {
            url: host,
            reason: "only loopback hosts are permitted".into(),
        },
        LoopbackHttp1Error::InvalidHeader(reason) => McpBridgeError::MalformedHttpResponse(reason),
        LoopbackHttp1Error::Io(io_err) => McpBridgeError::Io(io_err),
        LoopbackHttp1Error::Timeout => McpBridgeError::Timeout,
        LoopbackHttp1Error::ResponseTooLarge { limit } => McpBridgeError::FrameTooLarge { limit },
        LoopbackHttp1Error::MalformedResponse(reason) => {
            McpBridgeError::MalformedHttpResponse(reason)
        }
    })?;

    Ok(BridgeHttpResponse {
        status: resp.status,
        content_type: resp.header("content-type").map(ToOwned::to_owned),
        session_id: resp.header("mcp-session-id").map(ToOwned::to_owned),
        body: resp.body,
    })
}

fn extract_json_body_frame(body: &[u8]) -> Result<Vec<String>, McpBridgeError> {
    let text = std::str::from_utf8(body)
        .map_err(|err| McpBridgeError::MalformedHttpResponse(err.to_string()))?;
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let normalized = normalize_single_line_json(trimmed)?;
    Ok(vec![normalized])
}

fn extract_sse_jsonrpc_frames(body: &[u8]) -> Result<Vec<String>, McpBridgeError> {
    let text = std::str::from_utf8(body)
        .map_err(|err| McpBridgeError::MalformedHttpResponse(err.to_string()))?;
    let mut frames = Vec::new();
    let mut current_data: Vec<&str> = Vec::new();

    for raw_line in text.split('\n') {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        if line.is_empty() {
            if !current_data.is_empty() {
                let joined = current_data.join("\n");
                let trimmed = joined.trim();
                if !trimmed.is_empty() {
                    frames.push(normalize_single_line_json(trimmed)?);
                }
                current_data.clear();
            }
            continue;
        }
        if let Some(rest) = line.strip_prefix("data:") {
            let payload = rest.strip_prefix(' ').unwrap_or(rest);
            current_data.push(payload);
        }
    }

    if !current_data.is_empty() {
        let joined = current_data.join("\n");
        let trimmed = joined.trim();
        if !trimmed.is_empty() {
            frames.push(normalize_single_line_json(trimmed)?);
        }
    }

    Ok(frames)
}

fn normalize_single_line_json(raw: &str) -> Result<String, McpBridgeError> {
    if !raw.contains('\n') && !raw.contains('\r') {
        return Ok(raw.to_owned());
    }
    let value: serde_json::Value = serde_json::from_str(raw)
        .map_err(|err| McpBridgeError::MalformedHttpResponse(err.to_string()))?;
    serde_json::to_string(&value)
        .map_err(|err| McpBridgeError::MalformedHttpResponse(err.to_string()))
}

// Re-export header name constant for callers inspecting MCP session headers if needed.
pub const HEADER_MCP_SESSION_ID: HeaderName = HeaderName::from_static("mcp-session-id");

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn validates_loopback_urls_and_rejects_hostile_targets() {
        let ok_cases = [
            (
                "http://127.0.0.1:4310/mcp",
                "127.0.0.1",
                "127.0.0.1:4310",
                4310,
                "/mcp",
            ),
            (
                "http://localhost:14310/mcp",
                "127.0.0.1",
                "localhost:14310",
                14310,
                "/mcp",
            ),
            ("http://[::1]:8080/mcp", "::1", "[::1]:8080", 8080, "/mcp"),
        ];
        for (raw, connect_host, host_header, port, target) in ok_cases {
            let parsed = validate_loopback_mcp_url(raw).unwrap();
            assert_eq!(parsed.connect_host, connect_host);
            assert_eq!(parsed.host_header, host_header);
            assert_eq!(parsed.port, port);
            assert_eq!(parsed.request_target, target);
        }

        let bad_cases = [
            "",
            "https://127.0.0.1:4310/mcp",
            "http://127.0.0.1/mcp",
            "http://127.0.0.1:0/mcp",
            "http://0.0.0.0:4310/mcp",
            "http://127.0.0.2:4310/mcp",
            "http://user:pass@127.0.0.1:4310/mcp",
            "http://127.0.0.1:4310/mcp#frag",
            "http://127.0.0.1:4310/mcp\r\nX-Inject: 1",
        ];
        for raw in bad_cases {
            assert!(
                validate_loopback_mcp_url(raw).is_err(),
                "expected rejection for {raw:?}"
            );
        }
    }

    #[test]
    fn decodes_sse_and_chunked_http_responses() {
        let sse_payload = "data: {\"jsonrpc\":\"2.0\",\"id\":1}\n\n";
        let chunked = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nMcp-Session-Id: sess-42\r\nTransfer-Encoding: chunked\r\n\r\n{:x}\r\n{sse_payload}\r\n0\r\n\r\n",
            sse_payload.len()
        );
        let resp = crate::transport::loopback_http1::parse_http1_response(
            chunked.as_bytes(),
            MAX_HTTP_HEADER_BYTES,
            MAX_HTTP_RESPONSE_BYTES,
        )
        .unwrap();
        assert_eq!(resp.status, 200);
        assert_eq!(resp.header("mcp-session-id"), Some("sess-42"));
        let frames = extract_sse_jsonrpc_frames(&resp.body).unwrap();
        assert_eq!(frames, vec![r#"{"jsonrpc":"2.0","id":1}"#]);
    }
}
