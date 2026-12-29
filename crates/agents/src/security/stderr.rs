//! Bounded 4 KB UTF-8-safe redacted stderr ring buffer and 256 KB tool raw output truncation.

use serde_json::Value;

use crate::security::redaction::SecretRedactor;

/// Hard cap for retained sanitized stderr tail per subprocess (4 KB).
pub const STDERR_TAIL_MAX_BYTES: usize = 4096;

/// Hard cap for single `tool_update.raw_output` payloads (256 KB).
pub const MAX_RAW_OUTPUT_BYTES: usize = 262_144;

/// Result of enforcing the 256 KB cap on a tool update's `raw_output`.
#[derive(Debug, Clone, PartialEq)]
pub struct TruncatedRawOutput {
    /// Bounded JSON value (stringified & UTF-8-truncated when oversized).
    pub value: Value,
    /// `true` iff the payload exceeded `MAX_RAW_OUTPUT_BYTES` and was truncated.
    pub truncated: bool,
}

/// Truncate a tool output JSON value if its serialized byte size exceeds `MAX_RAW_OUTPUT_BYTES`.
#[must_use]
pub fn truncate_raw_output(value: Value) -> TruncatedRawOutput {
    match value {
        Value::String(text) => {
            if text.len() <= MAX_RAW_OUTPUT_BYTES {
                TruncatedRawOutput {
                    value: Value::String(text),
                    truncated: false,
                }
            } else {
                let end = floor_char_boundary(&text, MAX_RAW_OUTPUT_BYTES);
                TruncatedRawOutput {
                    value: Value::String(text[..end].to_owned()),
                    truncated: true,
                }
            }
        }
        other => {
            let serialized = serde_json::to_string(&other).unwrap_or_default();
            if serialized.len() <= MAX_RAW_OUTPUT_BYTES {
                TruncatedRawOutput {
                    value: other,
                    truncated: false,
                }
            } else {
                let end = floor_char_boundary(&serialized, MAX_RAW_OUTPUT_BYTES);
                TruncatedRawOutput {
                    value: Value::String(serialized[..end].to_owned()),
                    truncated: true,
                }
            }
        }
    }
}

/// Bounded 4 KB UTF-8-safe ring buffer for redacted child `stderr` diagnostics.
#[derive(Debug)]
pub struct SanitizedStderrTail {
    max_bytes: usize,
    redactor: SecretRedactor,
    utf8_pending: Vec<u8>,
    line_buf: String,
    tail: String,
}

impl SanitizedStderrTail {
    /// Create a ring buffer with the default 4 KB cap.
    #[must_use]
    pub fn new(redactor: SecretRedactor) -> Self {
        Self::with_capacity(STDERR_TAIL_MAX_BYTES, redactor)
    }

    /// Create a ring buffer with a custom byte cap.
    #[must_use]
    pub fn with_capacity(max_bytes: usize, redactor: SecretRedactor) -> Self {
        Self {
            max_bytes,
            redactor,
            utf8_pending: Vec::new(),
            line_buf: String::new(),
            tail: String::new(),
        }
    }

    /// Push raw stderr bytes, redacting complete lines and returning redacted lines emitted.
    pub fn push_bytes(&mut self, bytes: &[u8]) -> Vec<String> {
        let mut emitted = Vec::new();
        if bytes.is_empty() {
            return emitted;
        }

        let decoded = self.decode_utf8_stream(bytes);
        self.line_buf.push_str(&decoded);

        let mut cursor = 0;
        let mut appended_any = false;
        while let Some(rel_pos) = self.line_buf[cursor..].find('\n') {
            let end = cursor + rel_pos;
            let raw_line = self.line_buf[cursor..end].trim_end_matches('\r');
            let redacted = self.redactor.redact(raw_line);
            self.tail.push_str(&redacted);
            self.tail.push('\n');
            emitted.push(redacted);
            appended_any = true;
            cursor = end + 1;
        }
        if cursor > 0 {
            self.line_buf.drain(..cursor);
        }
        if appended_any {
            trim_front_to_max_bytes(&mut self.tail, self.max_bytes);
        }

        // Guard against adversarial single-line stderr floods without `\n`.
        let max_unterminated = self.max_bytes.saturating_mul(4).max(16_384);
        if self.line_buf.len() > max_unterminated {
            let chunk = std::mem::take(&mut self.line_buf);
            let redacted = self.redactor.redact(&chunk);
            self.append_tail_line(&redacted, false);
            emitted.push(redacted);
        }

        emitted
    }

    /// Flush any remaining partial line at EOF and return the final bounded redacted tail.
    pub fn finish(&mut self) -> String {
        if !self.utf8_pending.is_empty() {
            let leftover = std::mem::take(&mut self.utf8_pending);
            self.line_buf.push_str(&String::from_utf8_lossy(&leftover));
        }
        if !self.line_buf.is_empty() {
            let raw = std::mem::take(&mut self.line_buf);
            let trimmed = raw.trim_end_matches('\r');
            if !trimmed.is_empty() {
                let redacted = self.redactor.redact(trimmed);
                self.append_tail_line(&redacted, false);
            }
        }
        self.tail.clone()
    }

    /// Snapshot the current bounded redacted tail without consuming pending partial bytes.
    #[must_use]
    pub fn snapshot(&self) -> String {
        if self.line_buf.is_empty() && self.utf8_pending.is_empty() {
            return self.tail.clone();
        }
        let mut combined = self.tail.clone();
        let mut pending = self.line_buf.clone();
        if !self.utf8_pending.is_empty() {
            pending.push_str(&String::from_utf8_lossy(&self.utf8_pending));
        }
        let trimmed = pending.trim_end_matches('\r');
        if !trimmed.is_empty() {
            combined.push_str(&self.redactor.redact(trimmed));
        }
        trim_front_to_max_bytes(&mut combined, self.max_bytes);
        combined
    }

    fn decode_utf8_stream(&mut self, incoming: &[u8]) -> String {
        let mut combined;
        let slice = if self.utf8_pending.is_empty() {
            incoming
        } else {
            combined = std::mem::take(&mut self.utf8_pending);
            combined.extend_from_slice(incoming);
            combined.as_slice()
        };

        let mut out = String::new();
        let mut rest = slice;
        loop {
            match std::str::from_utf8(rest) {
                Ok(valid) => {
                    out.push_str(valid);
                    break;
                }
                Err(err) => {
                    let valid_up_to = err.valid_up_to();
                    if valid_up_to > 0
                        && let Ok(valid) = std::str::from_utf8(&rest[..valid_up_to])
                    {
                        out.push_str(valid);
                    }
                    let after = &rest[valid_up_to..];
                    match err.error_len() {
                        Some(invalid_len) => {
                            out.push(char::REPLACEMENT_CHARACTER);
                            rest = &after[invalid_len..];
                        }
                        None => {
                            // Incomplete multi-byte sequence at chunk boundary; keep for next push.
                            self.utf8_pending.extend_from_slice(after);
                            break;
                        }
                    }
                }
            }
        }
        out
    }

    fn append_tail_line(&mut self, redacted: &str, with_newline: bool) {
        self.tail.push_str(redacted);
        if with_newline {
            self.tail.push('\n');
        }
        trim_front_to_max_bytes(&mut self.tail, self.max_bytes);
    }
}

fn trim_front_to_max_bytes(buf: &mut String, max_bytes: usize) {
    if buf.len() <= max_bytes {
        return;
    }
    let mut drop_idx = buf.len().saturating_sub(max_bytes);
    while drop_idx < buf.len() && !buf.is_char_boundary(drop_idx) {
        drop_idx += 1;
    }
    buf.drain(..drop_idx);
}

fn floor_char_boundary(s: &str, max: usize) -> usize {
    if max >= s.len() {
        return s.len();
    }
    let mut idx = max;
    while idx > 0 && !s.is_char_boundary(idx) {
        idx -= 1;
    }
    idx
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn stderr_ring_enforces_4kb_utf8_boundary_redacts_secrets_and_flushes_eof() {
        let redactor = SecretRedactor::with_dynamic_secrets(["dyn-secret-999"]);
        let mut ring = SanitizedStderrTail::new(redactor);

        // Push > 6 KB of multi-byte CJK UTF-8 + secrets split across chunk boundaries.
        let line = "日志前缀 Bearer topsecret1234567890 dyn-secret-999 中文内容\n";
        let bytes = line.as_bytes();
        for _ in 0..100 {
            // Split mid-UTF-8 character!
            ring.push_bytes(&bytes[..5]);
            ring.push_bytes(&bytes[5..]);
        }
        // Partial unterminated trailing line containing a secret.
        ring.push_bytes(b"final-eof sk-proj-9999999999999999");

        let final_tail = ring.finish();
        assert!(
            final_tail.len() <= STDERR_TAIL_MAX_BYTES,
            "tail exceeded 4 KB: {}",
            final_tail.len()
        );
        assert!(final_tail.contains("final-eof [REDACTED]"));
        assert!(!final_tail.contains("topsecret1234567890"));
        assert!(!final_tail.contains("dyn-secret-999"));
        assert!(!final_tail.contains("9999999999999999"));

        // Linear-time regression check against adversarial single-chunk newline floods.
        let mut flood_ring = SanitizedStderrTail::new(SecretRedactor::default());
        let flood = vec![b'\n'; 262_144];
        let emitted = flood_ring.push_bytes(&flood);
        assert_eq!(emitted.len(), 262_144);
        assert_eq!(flood_ring.finish().len(), STDERR_TAIL_MAX_BYTES);
    }

    #[test]
    fn raw_output_truncates_above_256kb_on_valid_utf8_boundary() {
        let small = truncate_raw_output(Value::String("ok".to_owned()));
        assert!(!small.truncated);
        assert_eq!(small.value, Value::String("ok".to_owned()));

        // Multi-byte 3-byte UTF-8 char '中' repeated so byte boundary lands mid-character.
        let huge_text = "中".repeat(100_000); // 300,000 bytes > 262,144
        let out = truncate_raw_output(Value::String(huge_text));
        assert!(out.truncated);
        let s = out.value.as_str().expect("truncated string value");
        assert!(s.len() <= MAX_RAW_OUTPUT_BYTES);
        assert_eq!(s.len() % 3, 0);
        assert!(s.len() > MAX_RAW_OUTPUT_BYTES - 3);
    }
}
