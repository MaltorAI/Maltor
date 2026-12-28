//! Loopback host normalization and bounded raw HTTP/1.1 client for internal daemon probes and
//! the stdio-to-HTTP `mcp-bridge`.

use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

/// Classifies a loopback host literal into `(connect_host, display_host)`.
///
/// Accepts only `127.0.0.1`, `localhost`, `::1`, and `[::1]` (case-insensitive, trimmed).
#[must_use]
pub(crate) fn classify_loopback_host(host: &str) -> Option<(&'static str, &'static str)> {
    match host.trim().to_ascii_lowercase().as_str() {
        "127.0.0.1" => Some(("127.0.0.1", "127.0.0.1")),
        "localhost" => Some(("127.0.0.1", "localhost")),
        "::1" | "[::1]" => Some(("::1", "[::1]")),
        _ => None,
    }
}

/// Returns `true` when `host` is a strict loopback literal (`127.0.0.1`, `localhost`, `::1`, `[::1]`).
#[must_use]
pub(crate) fn is_loopback_host(host: &str) -> bool {
    classify_loopback_host(host).is_some()
}

/// Normalizes a loopback host/port into `(connect_host, host_header, http_base_url)` using
/// numeric loopback addresses (`127.0.0.1` or `[::1]`) to avoid DNS/IPv6 mismatches.
#[must_use]
pub(crate) fn normalize_loopback_target(
    host: &str,
    port: u16,
) -> Option<(&'static str, String, String)> {
    let (connect_host, _) = classify_loopback_host(host)?;
    let url_host = if connect_host == "::1" {
        "[::1]"
    } else {
        connect_host
    };
    Some((
        connect_host,
        format!("{url_host}:{port}"),
        format!("http://{url_host}:{port}"),
    ))
}

/// Errors produced by [`send_loopback_http1`].
#[derive(Debug, thiserror::Error)]
pub(crate) enum LoopbackHttp1Error {
    #[error("refusing non-loopback HTTP/1.1 target host '{0}'")]
    NonLoopbackHost(String),
    #[error("invalid HTTP/1.1 header/request field: {0}")]
    InvalidHeader(String),
    #[error("loopback HTTP/1.1 I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("loopback HTTP/1.1 request timed out")]
    Timeout,
    #[error("HTTP/1.1 response exceeds maximum size of {limit} bytes")]
    ResponseTooLarge { limit: usize },
    #[error("malformed HTTP/1.1 response: {0}")]
    MalformedResponse(String),
}

/// Parameters for a single bounded HTTP/1.1 loopback request with `Connection: close`.
pub(crate) struct LoopbackHttp1Request<'a> {
    pub connect_host: &'a str,
    pub port: u16,
    pub method: &'a str,
    pub target: &'a str,
    pub host_header: &'a str,
    pub headers: &'a [(&'a str, &'a str)],
    pub body: &'a [u8],
    pub max_header_bytes: usize,
    pub max_body_bytes: usize,
    pub timeout: Duration,
}

/// Parsed bounded HTTP/1.1 response.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LoopbackHttp1Response {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl LoopbackHttp1Response {
    /// Returns the first header value matching `name` ASCII case-insensitively.
    #[must_use]
    pub(crate) fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

fn contains_crlf_or_nul(value: &str) -> bool {
    value.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
}

fn validate_request(req: &LoopbackHttp1Request<'_>) -> Result<(), LoopbackHttp1Error> {
    if !is_loopback_host(req.connect_host) {
        return Err(LoopbackHttp1Error::NonLoopbackHost(
            req.connect_host.to_owned(),
        ));
    }
    for (label, value) in [
        ("method", req.method),
        ("target", req.target),
        ("host", req.host_header),
    ] {
        if value.is_empty() || contains_crlf_or_nul(value) {
            return Err(LoopbackHttp1Error::InvalidHeader(format!(
                "{label} must be non-empty and free of CRLF/NUL bytes"
            )));
        }
    }
    for &(name, value) in req.headers {
        if name.is_empty()
            || name.contains(':')
            || contains_crlf_or_nul(name)
            || contains_crlf_or_nul(value)
        {
            return Err(LoopbackHttp1Error::InvalidHeader(format!(
                "header '{name}' contains forbidden characters"
            )));
        }
    }
    Ok(())
}

/// Sends a single bounded HTTP/1.1 request to a strictly validated loopback target.
pub(crate) async fn send_loopback_http1(
    req: &LoopbackHttp1Request<'_>,
) -> Result<LoopbackHttp1Response, LoopbackHttp1Error> {
    validate_request(req)?;
    tokio::time::timeout(req.timeout, send_loopback_http1_inner(req))
        .await
        .map_err(|_| LoopbackHttp1Error::Timeout)?
}

async fn send_loopback_http1_inner(
    req: &LoopbackHttp1Request<'_>,
) -> Result<LoopbackHttp1Response, LoopbackHttp1Error> {
    let mut stream = TcpStream::connect((req.connect_host, req.port)).await?;

    let mut wire = format!(
        "{} {} HTTP/1.1\r\nHost: {}\r\n",
        req.method, req.target, req.host_header
    );
    for &(name, value) in req.headers {
        wire.push_str(name);
        wire.push_str(": ");
        wire.push_str(value);
        wire.push_str("\r\n");
    }
    if !req.body.is_empty() {
        wire.push_str(&format!("Content-Length: {}\r\n", req.body.len()));
    }
    wire.push_str("Connection: close\r\n\r\n");

    stream.write_all(wire.as_bytes()).await?;
    if !req.body.is_empty() {
        stream.write_all(req.body).await?;
    }
    stream.flush().await?;

    let max_total = req.max_header_bytes.saturating_add(req.max_body_bytes);
    let mut raw = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        match stream.read(&mut chunk).await {
            Ok(0) => break,
            Ok(n) => {
                if raw.len().saturating_add(n) > max_total {
                    return Err(LoopbackHttp1Error::ResponseTooLarge {
                        limit: req.max_body_bytes,
                    });
                }
                raw.extend_from_slice(&chunk[..n]);
                if http1_response_complete(&raw, req.max_body_bytes) {
                    break;
                }
            }
            // Early 401/403 responses from an HTTP/1.1 server that closes without draining a
            // POST body can surface as ECONNRESET after the complete response bytes arrived.
            Err(err) if err.kind() == std::io::ErrorKind::ConnectionReset && !raw.is_empty() => {
                break;
            }
            Err(err) => return Err(LoopbackHttp1Error::Io(err)),
        }
    }

    parse_http1_response(&raw, req.max_header_bytes, req.max_body_bytes)
}

fn parse_framing(header_lines: impl Iterator<Item = impl AsRef<str>>) -> (Option<usize>, bool) {
    let mut content_length = None;
    let mut is_chunked = false;
    for line in header_lines {
        if let Some((name, val)) = line.as_ref().split_once(':') {
            let val = val.trim();
            if name.eq_ignore_ascii_case("content-length") {
                content_length = val.parse::<usize>().ok();
            } else if name.eq_ignore_ascii_case("transfer-encoding")
                && val.to_ascii_lowercase().contains("chunked")
            {
                is_chunked = true;
            }
        }
    }
    (content_length, is_chunked)
}

fn http1_response_complete(raw: &[u8], max_body_bytes: usize) -> bool {
    let Some(header_end) = raw.windows(4).position(|w| w == b"\r\n\r\n") else {
        return false;
    };
    let Ok(head) = std::str::from_utf8(&raw[..header_end]) else {
        return false;
    };
    let body = &raw[header_end + 4..];
    let (content_length, is_chunked) = parse_framing(head.split("\r\n").skip(1));
    if let Some(len) = content_length {
        return body.len() >= len;
    }
    is_chunked && decode_chunked_body(body, max_body_bytes).is_ok()
}

/// Parses a raw HTTP/1.1 response with bounded header and body limits.
pub(crate) fn parse_http1_response(
    raw: &[u8],
    max_header_bytes: usize,
    max_body_bytes: usize,
) -> Result<LoopbackHttp1Response, LoopbackHttp1Error> {
    let header_end = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| LoopbackHttp1Error::MalformedResponse("missing header terminator".into()))?;
    if header_end > max_header_bytes {
        return Err(LoopbackHttp1Error::MalformedResponse(
            "response headers exceed limit".into(),
        ));
    }

    let head = std::str::from_utf8(&raw[..header_end])
        .map_err(|err| LoopbackHttp1Error::MalformedResponse(err.to_string()))?;
    let mut lines = head.split("\r\n");
    let status_line = lines
        .next()
        .ok_or_else(|| LoopbackHttp1Error::MalformedResponse("missing status line".into()))?;
    let status = status_line
        .split_whitespace()
        .nth(1)
        .ok_or_else(|| LoopbackHttp1Error::MalformedResponse("missing status code".into()))?
        .parse::<u16>()
        .map_err(|_| LoopbackHttp1Error::MalformedResponse("non-numeric status code".into()))?;

    let mut headers = Vec::new();
    let mut content_length: Option<usize> = None;
    let mut is_chunked = false;

    for line in lines {
        if let Some((name, val)) = line.split_once(':') {
            let trimmed_name = name.trim();
            let trimmed_val = val.trim();
            if trimmed_name.eq_ignore_ascii_case("content-length") {
                content_length = trimmed_val.parse::<usize>().ok();
            } else if trimmed_name.eq_ignore_ascii_case("transfer-encoding")
                && trimmed_val.to_ascii_lowercase().contains("chunked")
            {
                is_chunked = true;
            }
            headers.push((trimmed_name.to_owned(), trimmed_val.to_owned()));
        }
    }

    let raw_body = &raw[header_end + 4..];
    let body = if is_chunked {
        decode_chunked_body(raw_body, max_body_bytes)?
    } else if let Some(len) = content_length {
        if len > max_body_bytes {
            return Err(LoopbackHttp1Error::ResponseTooLarge {
                limit: max_body_bytes,
            });
        }
        if raw_body.len() < len {
            return Err(LoopbackHttp1Error::MalformedResponse(
                "truncated HTTP body shorter than Content-Length".into(),
            ));
        }
        raw_body[..len].to_vec()
    } else {
        if raw_body.len() > max_body_bytes {
            return Err(LoopbackHttp1Error::ResponseTooLarge {
                limit: max_body_bytes,
            });
        }
        raw_body.to_vec()
    };

    Ok(LoopbackHttp1Response {
        status,
        headers,
        body,
    })
}

/// Decodes an HTTP/1.1 `Transfer-Encoding: chunked` body while enforcing `max_body_bytes`.
pub(crate) fn decode_chunked_body(
    raw: &[u8],
    max_body_bytes: usize,
) -> Result<Vec<u8>, LoopbackHttp1Error> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    while pos < raw.len() {
        let crlf_rel = raw[pos..]
            .windows(2)
            .position(|w| w == b"\r\n")
            .ok_or_else(|| {
                LoopbackHttp1Error::MalformedResponse("unterminated chunk size".into())
            })?;
        let size_line = std::str::from_utf8(&raw[pos..pos + crlf_rel])
            .map_err(|err| LoopbackHttp1Error::MalformedResponse(err.to_string()))?;
        let size_hex = size_line.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(size_hex, 16)
            .map_err(|_| LoopbackHttp1Error::MalformedResponse("invalid chunk size hex".into()))?;
        pos += crlf_rel + 2;
        if size == 0 {
            return Ok(out);
        }
        if out.len().saturating_add(size) > max_body_bytes {
            return Err(LoopbackHttp1Error::ResponseTooLarge {
                limit: max_body_bytes,
            });
        }
        let end = pos.saturating_add(size);
        if end + 2 > raw.len() || &raw[end..end + 2] != b"\r\n" {
            return Err(LoopbackHttp1Error::MalformedResponse(
                "truncated chunk payload".into(),
            ));
        }
        out.extend_from_slice(&raw[pos..end]);
        pos = end + 2;
    }
    Err(LoopbackHttp1Error::MalformedResponse(
        "missing terminal zero-length chunk".into(),
    ))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn decodes_chunked_bodies_and_rejects_malformed_or_oversized_payloads() {
        let valid = b"5;ext=1\r\nhello\r\n6\r\n world\r\n0\r\n\r\n";
        assert_eq!(decode_chunked_body(valid, 64).unwrap(), b"hello world");

        let oversized = decode_chunked_body(valid, 10).unwrap_err();
        assert!(matches!(
            oversized,
            LoopbackHttp1Error::ResponseTooLarge { limit: 10 }
        ));

        let missing_terminator = b"5\r\nhello\r\n";
        assert!(matches!(
            decode_chunked_body(missing_terminator, 64),
            Err(LoopbackHttp1Error::MalformedResponse(_))
        ));

        let truncated_chunk = b"5\r\nhe\r\n";
        assert!(matches!(
            decode_chunked_body(truncated_chunk, 64),
            Err(LoopbackHttp1Error::MalformedResponse(_))
        ));
    }

    #[test]
    fn enforces_max_body_cap_on_content_length_and_headers() {
        let oversized_body = b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nabc";
        assert!(matches!(
            parse_http1_response(oversized_body, 1024, 10),
            Err(LoopbackHttp1Error::ResponseTooLarge { limit: 10 })
        ));

        let oversized_head = b"HTTP/1.1 200 OK\r\nX-Long: 1234567890\r\n\r\n";
        assert!(matches!(
            parse_http1_response(oversized_head, 16, 64),
            Err(LoopbackHttp1Error::MalformedResponse(_))
        ));
    }

    #[tokio::test]
    async fn rejects_non_loopback_hosts_and_crlf_headers_before_connecting() {
        let non_loopback = LoopbackHttp1Request {
            connect_host: "example.com",
            port: 80,
            method: "GET",
            target: "/",
            host_header: "example.com:80",
            headers: &[],
            body: &[],
            max_header_bytes: 4096,
            max_body_bytes: 4096,
            timeout: Duration::from_secs(1),
        };
        assert!(matches!(
            send_loopback_http1(&non_loopback).await,
            Err(LoopbackHttp1Error::NonLoopbackHost(_))
        ));

        let crlf_header = LoopbackHttp1Request {
            connect_host: "127.0.0.1",
            port: 4310,
            method: "GET",
            target: "/",
            host_header: "127.0.0.1:4310",
            headers: &[("Authorization", "Bearer ok\r\nX-Injected: 1")],
            body: &[],
            max_header_bytes: 4096,
            max_body_bytes: 4096,
            timeout: Duration::from_secs(1),
        };
        assert!(matches!(
            send_loopback_http1(&crlf_header).await,
            Err(LoopbackHttp1Error::InvalidHeader(_))
        ));
    }

    #[test]
    fn normalizes_loopback_hosts_consistently() {
        assert_eq!(
            classify_loopback_host("127.0.0.1"),
            Some(("127.0.0.1", "127.0.0.1"))
        );
        assert_eq!(
            classify_loopback_host(" LOCALHOST "),
            Some(("127.0.0.1", "localhost"))
        );
        assert_eq!(classify_loopback_host("::1"), Some(("::1", "[::1]")));
        assert_eq!(classify_loopback_host("[::1]"), Some(("::1", "[::1]")));
        assert_eq!(classify_loopback_host("127.0.0.2"), None);
        assert_eq!(classify_loopback_host("0.0.0.0"), None);

        assert_eq!(
            normalize_loopback_target("localhost", 4310),
            Some((
                "127.0.0.1",
                "127.0.0.1:4310".to_owned(),
                "http://127.0.0.1:4310".to_owned()
            ))
        );
        assert_eq!(
            normalize_loopback_target("::1", 4310),
            Some((
                "::1",
                "[::1]:4310".to_owned(),
                "http://[::1]:4310".to_owned()
            ))
        );
    }

    mod prop_tests {
        use super::*;
        use proptest::prelude::*;

        fn encode_chunked(data: &[u8], chunk_sizes: &[usize]) -> Vec<u8> {
            let mut out = Vec::new();
            let mut pos = 0usize;
            let mut idx = 0usize;
            while pos < data.len() {
                let size = chunk_sizes[idx % chunk_sizes.len()].max(1);
                idx += 1;
                let end = (pos + size).min(data.len());
                let slice = &data[pos..end];
                out.extend_from_slice(format!("{:x}\r\n", slice.len()).as_bytes());
                out.extend_from_slice(slice);
                out.extend_from_slice(b"\r\n");
                pos = end;
            }
            out.extend_from_slice(b"0\r\n\r\n");
            out
        }

        proptest! {
            #![proptest_config(ProptestConfig::with_cases(64))]

            #[test]
            fn prop_decode_chunked_body_roundtrips_arbitrary_chunks_and_enforces_limit(
                payload in proptest::collection::vec(any::<u8>(), 0..256),
                chunk_sizes in proptest::collection::vec(1usize..32, 1..16),
            ) {
                let encoded = encode_chunked(&payload, &chunk_sizes);
                let decoded = decode_chunked_body(&encoded, payload.len().max(1)).expect("valid chunked");
                prop_assert_eq!(decoded, payload.clone());

                if !payload.is_empty() {
                    let too_small = payload.len() - 1;
                    let err = decode_chunked_body(&encoded, too_small);
                    prop_assert!(
                        matches!(err, Err(LoopbackHttp1Error::ResponseTooLarge { limit }) if limit == too_small),
                        "expected ResponseTooLarge({too_small}), got {err:?}"
                    );
                }
            }
        }
    }
}
