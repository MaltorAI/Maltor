//! Outbound HTTP/SOCKS5 proxy validation and child-process environment injection.

mod config;

pub use config::{ProxyConfig, ProxyError, ProxyUrl, REQUIRED_NO_PROXY_ENTRIES};
