//! Stream framing utilities for newline-delimited JSON agent wire protocols.

pub mod json_lines;

pub use json_lines::{DEFAULT_MAX_LINE_BYTES, JsonLineFramer};
