//! Streamable HTTP `/mcp` server (`rmcp` 3.17) and loopback stdio-to-HTTP `mcp-bridge`.

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::header::{
    ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_METHODS, ACCESS_CONTROL_ALLOW_ORIGIN,
    ACCESS_CONTROL_MAX_AGE, AUTHORIZATION, HOST, HeaderName, HeaderValue, ORIGIN, VARY,
};
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use maltor_contract::errors::{DomainError, DomainErrorEnvelope, ErrorCode};
use maltor_contract::ids::DaemonInstanceId;
use maltor_daemon_core::runtime::extract_bearer_header;
use maltor_daemon_core::time::now_utc_iso8601;
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{CallToolResult, ContentBlock, Implementation, ServerCapabilities, ServerConfig};
use rmcp::schemars;
use rmcp::transport::streamable_http_server::{
    StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
};
use rmcp::{ErrorData as McpError, ServerHandler, tool, tool_handler, tool_router};
use serde::Deserialize;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;

use crate::error::TransportError;
use crate::state::MaltordState;

/// Maximum incoming JSON-RPC line length accepted by `mcp-bridge` (4 MiB).
pub const MAX_MCP_LINE_BYTES: usize = 4 * 1024 * 1024;
const MAX_HTTP_HEADER_BYTES: usize = 64 * 1024;
const MAX_HTTP_RESPONSE_BYTES: usize = 16 * 1024 * 1024;
const BRIDGE_IO_TIMEOUT: Duration = Duration::from_secs(30);

const MCP_CORS_ALLOW_METHODS: &str = "GET, POST, DELETE, OPTIONS";
const MCP_CORS_ALLOW_HEADERS: &str = "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID, X-Request-Id";
const MCP_CORS_MAX_AGE: &str = "600";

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
    // Stateless JSON-first Streamable HTTP allows both full `initialize -> notifications/initialized
    // -> tools/call` sessions and single-POST `tools/call` calls, while `OriginHostPolicy` acts as
    // the single authoritative Host/Origin guard ahead of `rmcp`.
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
    let host_header = match header_to_opt_str(request.headers().get(HOST)) {
        Ok(val) => val,
        Err(()) => {
            return forbidden_origin_response("Invalid Host header encoding");
        }
    };
    let origin_header = match header_to_opt_str(request.headers().get(ORIGIN)) {
        Ok(val) => val,
        Err(()) => {
            return forbidden_origin_response("Invalid Origin header encoding");
        }
    };

    let allowed_origin = match mcp
        .daemon
        .origin_host_policy
        .validate(host_header, origin_header)
    {
        Ok(origin) => origin,
        Err(err) => return TransportError::Domain(err).into_response(),
    };

    if request.method() == Method::OPTIONS {
        let mut response = StatusCode::NO_CONTENT.into_response();
        apply_mcp_cors_headers(&mut response, allowed_origin.as_deref());
        return response;
    }

    let auth_header = request
        .headers()
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok());
    let authorized = extract_bearer_header(auth_header)
        .is_some_and(|token| mcp.daemon.token_store.verify_mcp_or_primary(token));
    if !authorized {
        let mut response = unauthorized_response("Missing or invalid MCP bearer token");
        apply_mcp_cors_headers(&mut response, allowed_origin.as_deref());
        return response;
    }

    let raw_response = mcp.service.handle(request).await;
    let mut response = raw_response.map(Body::new);
    apply_mcp_cors_headers(&mut response, allowed_origin.as_deref());
    response
}

fn header_to_opt_str(value: Option<&HeaderValue>) -> Result<Option<&str>, ()> {
    match value {
        Some(v) => v.to_str().map(Some).map_err(|_| ()),
        None => Ok(None),
    }
}

fn forbidden_origin_response(message: &str) -> Response {
    TransportError::Domain(DomainError::new(DomainErrorEnvelope {
        code: ErrorCode::ForbiddenOrigin,
        message: message.to_owned(),
        retryable: false,
        details: None,
    }))
    .into_response()
}

fn unauthorized_response(message: &str) -> Response {
    TransportError::Domain(DomainError::new(DomainErrorEnvelope {
        code: ErrorCode::Unauthorized,
        message: message.to_owned(),
        retryable: false,
        details: None,
    }))
    .into_response()
}

fn apply_mcp_cors_headers(response: &mut Response, allowed_origin: Option<&str>) {
    let Some(origin) = allowed_origin else {
        return;
    };
    let Ok(origin_value) = HeaderValue::from_str(origin) else {
        return;
    };
    let headers = response.headers_mut();
    headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, origin_value);
    append_vary_origin(headers);
    headers.insert(
        ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static(MCP_CORS_ALLOW_METHODS),
    );
    headers.insert(
        ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static(MCP_CORS_ALLOW_HEADERS),
    );
    headers.insert(
        ACCESS_CONTROL_MAX_AGE,
        HeaderValue::from_static(MCP_CORS_MAX_AGE),
    );
}

fn append_vary_origin(headers: &mut axum::http::HeaderMap) {
    if let Some(existing) = headers.get(VARY).and_then(|v| v.to_str().ok()) {
        let already_has_origin = existing
            .split(',')
            .any(|part| part.trim().eq_ignore_ascii_case("origin"));
        if already_has_origin {
            return;
        }
        let combined = format!("{existing}, Origin");
        if let Ok(val) = HeaderValue::from_str(&combined) {
            headers.insert(VARY, val);
        }
    } else {
        headers.insert(VARY, HeaderValue::from_static("Origin"));
    }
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
            let lower_host = host.to_ascii_lowercase();
            match lower_host.as_str() {
                "127.0.0.1" => ("127.0.0.1".to_owned(), "127.0.0.1".to_owned(), port_str),
                "localhost" => ("127.0.0.1".to_owned(), "localhost".to_owned(), port_str),
                _ => {
                    return Err(invalid(
                        "only loopback hosts (127.0.0.1, localhost, [::1]) are permitted",
                    ));
                }
            }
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

        let http_resp = tokio::time::timeout(
            BRIDGE_IO_TIMEOUT,
            post_jsonrpc_http1(
                &endpoint,
                frame.as_bytes(),
                bearer_token,
                session_id.as_deref(),
            ),
        )
        .await
        .map_err(|_| McpBridgeError::Timeout)??;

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
    let mut stream = TcpStream::connect((endpoint.connect_host.as_str(), endpoint.port)).await?;

    let mut req = format!(
        "POST {} HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n",
        endpoint.request_target,
        endpoint.host_header,
        body.len()
    );
    if let Some(token) = bearer_token {
        req.push_str(&format!("Authorization: Bearer {token}\r\n"));
    }
    if let Some(sid) = session_id {
        req.push_str(&format!("Mcp-Session-Id: {sid}\r\n"));
    }
    req.push_str("\r\n");

    stream.write_all(req.as_bytes()).await?;
    stream.write_all(body).await?;
    stream.flush().await?;

    let mut raw = Vec::new();
    let mut chunk = [0u8; 8192];
    let max_total = MAX_HTTP_HEADER_BYTES + MAX_HTTP_RESPONSE_BYTES;
    loop {
        match stream.read(&mut chunk).await {
            Ok(0) => break,
            Ok(n) => {
                if raw.len().saturating_add(n) > max_total {
                    return Err(McpBridgeError::FrameTooLarge {
                        limit: MAX_HTTP_RESPONSE_BYTES,
                    });
                }
                raw.extend_from_slice(&chunk[..n]);
                if http1_response_complete(&raw) {
                    break;
                }
            }
            // Early 401/403 responses from an HTTP/1.1 server that closes without draining a
            // POST body can surface as ECONNRESET after the complete response bytes arrived.
            Err(err) if err.kind() == std::io::ErrorKind::ConnectionReset && !raw.is_empty() => {
                break;
            }
            Err(err) => return Err(McpBridgeError::Io(err)),
        }
    }

    parse_http1_response(&raw)
}

fn http1_response_complete(raw: &[u8]) -> bool {
    let Some(header_end) = raw.windows(4).position(|w| w == b"\r\n\r\n") else {
        return false;
    };
    let Ok(head) = std::str::from_utf8(&raw[..header_end]) else {
        return false;
    };
    let body = &raw[header_end + 4..];
    for line in head.split("\r\n").skip(1) {
        if let Some((name, val)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("content-length")
                && let Ok(len) = val.trim().parse::<usize>()
            {
                return body.len() >= len;
            }
            if name.eq_ignore_ascii_case("transfer-encoding")
                && val.to_ascii_lowercase().contains("chunked")
            {
                return decode_chunked_body(body).is_ok();
            }
        }
    }
    false
}

fn parse_http1_response(raw: &[u8]) -> Result<BridgeHttpResponse, McpBridgeError> {
    let header_end = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| McpBridgeError::MalformedHttpResponse("missing header terminator".into()))?;
    if header_end > MAX_HTTP_HEADER_BYTES {
        return Err(McpBridgeError::MalformedHttpResponse(
            "response headers exceed limit".into(),
        ));
    }

    let head = std::str::from_utf8(&raw[..header_end])
        .map_err(|err| McpBridgeError::MalformedHttpResponse(err.to_string()))?;
    let mut lines = head.split("\r\n");
    let status_line = lines
        .next()
        .ok_or_else(|| McpBridgeError::MalformedHttpResponse("missing status line".into()))?;
    let status_code = status_line
        .split_whitespace()
        .nth(1)
        .ok_or_else(|| McpBridgeError::MalformedHttpResponse("missing status code".into()))?
        .parse::<u16>()
        .map_err(|_| McpBridgeError::MalformedHttpResponse("non-numeric status code".into()))?;

    let mut content_type: Option<String> = None;
    let mut session_id: Option<String> = None;
    let mut content_length: Option<usize> = None;
    let mut is_chunked = false;

    for line in lines {
        if let Some((name, val)) = line.split_once(':') {
            let val = val.trim();
            if name.eq_ignore_ascii_case("content-type") {
                content_type = Some(val.to_owned());
            } else if name.eq_ignore_ascii_case("mcp-session-id") {
                session_id = Some(val.to_owned());
            } else if name.eq_ignore_ascii_case("content-length") {
                content_length = val.parse::<usize>().ok();
            } else if name.eq_ignore_ascii_case("transfer-encoding")
                && val.to_ascii_lowercase().contains("chunked")
            {
                is_chunked = true;
            }
        }
    }

    let raw_body = &raw[header_end + 4..];
    let body = if is_chunked {
        decode_chunked_body(raw_body)?
    } else if let Some(len) = content_length {
        if raw_body.len() < len {
            return Err(McpBridgeError::MalformedHttpResponse(
                "truncated HTTP body shorter than Content-Length".into(),
            ));
        }
        raw_body[..len].to_vec()
    } else {
        raw_body.to_vec()
    };

    Ok(BridgeHttpResponse {
        status: status_code,
        content_type,
        session_id,
        body,
    })
}

fn decode_chunked_body(raw: &[u8]) -> Result<Vec<u8>, McpBridgeError> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    while pos < raw.len() {
        let crlf_rel = raw[pos..]
            .windows(2)
            .position(|w| w == b"\r\n")
            .ok_or_else(|| {
                McpBridgeError::MalformedHttpResponse("unterminated chunk size".into())
            })?;
        let size_line = std::str::from_utf8(&raw[pos..pos + crlf_rel])
            .map_err(|err| McpBridgeError::MalformedHttpResponse(err.to_string()))?;
        let size_hex = size_line.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(size_hex, 16)
            .map_err(|_| McpBridgeError::MalformedHttpResponse("invalid chunk size hex".into()))?;
        pos += crlf_rel + 2;
        if size == 0 {
            return Ok(out);
        }
        if out.len().saturating_add(size) > MAX_HTTP_RESPONSE_BYTES {
            return Err(McpBridgeError::FrameTooLarge {
                limit: MAX_HTTP_RESPONSE_BYTES,
            });
        }
        let end = pos.saturating_add(size);
        if end + 2 > raw.len() || &raw[end..end + 2] != b"\r\n" {
            return Err(McpBridgeError::MalformedHttpResponse(
                "truncated chunk payload".into(),
            ));
        }
        out.extend_from_slice(&raw[pos..end]);
        pos = end + 2;
    }
    Err(McpBridgeError::MalformedHttpResponse(
        "missing terminal zero-length chunk".into(),
    ))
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
        let resp = parse_http1_response(chunked.as_bytes()).unwrap();
        assert_eq!(resp.status, 200);
        assert_eq!(resp.session_id.as_deref(), Some("sess-42"));
        let frames = extract_sse_jsonrpc_frames(&resp.body).unwrap();
        assert_eq!(frames, vec![r#"{"jsonrpc":"2.0","id":1}"#]);
    }
}
