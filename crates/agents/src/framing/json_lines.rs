//! Pure UTF-8 `\n` JSONL framer with hard single-line byte caps.
//!
//! Splits strictly on raw `0x0A` (`\n`), stripping at most one trailing `0x0D` (`\r`),
//! so legal JSON strings containing `U+2028` / `U+2029` are never corrupted.

use crate::error::AgentError;

/// Default maximum single-line frame size in bytes (16 MiB).
pub const DEFAULT_MAX_LINE_BYTES: usize = 16 * 1024 * 1024;

/// Streaming byte-level JSONL framer.
#[derive(Debug)]
pub struct JsonLineFramer {
    max_line_bytes: usize,
    buffer: Vec<u8>,
}

impl Default for JsonLineFramer {
    fn default() -> Self {
        Self::new(DEFAULT_MAX_LINE_BYTES)
    }
}

impl JsonLineFramer {
    /// Create a framer enforcing `max_line_bytes` per line.
    #[must_use]
    pub fn new(max_line_bytes: usize) -> Self {
        Self {
            max_line_bytes,
            buffer: Vec::new(),
        }
    }

    /// Configured maximum single-line byte cap.
    #[must_use]
    pub const fn max_line_bytes(&self) -> usize {
        self.max_line_bytes
    }

    /// Current buffered partial-line length in bytes.
    #[must_use]
    pub fn buffered_len(&self) -> usize {
        self.buffer.len()
    }

    /// Push a chunk of wire bytes and return any complete UTF-8 lines.
    ///
    /// Fails closed immediately if an unterminated line exceeds `max_line_bytes`
    /// or contains invalid UTF-8, discarding buffered bytes to prevent unbounded growth.
    pub fn push(&mut self, chunk: &[u8]) -> Result<Vec<String>, AgentError> {
        let mut lines = Vec::new();
        let mut rest = chunk;

        while let Some(newline_pos) = rest.iter().position(|&b| b == b'\n') {
            let segment = &rest[..newline_pos];
            rest = &rest[newline_pos + 1..];

            if self.buffer.is_empty() {
                let payload = strip_single_trailing_cr(segment);
                if payload.len() > self.max_line_bytes {
                    return Err(AgentError::FrameTooLarge {
                        limit: self.max_line_bytes,
                        observed: payload.len(),
                    });
                }
                if !payload.is_empty() {
                    let line = std::str::from_utf8(payload)
                        .map_err(|_| AgentError::InvalidUtf8)?
                        .to_owned();
                    lines.push(line);
                }
            } else {
                let trailing_cr =
                    usize::from(segment.last().or_else(|| self.buffer.last()) == Some(&b'\r'));
                let effective_len = self
                    .buffer
                    .len()
                    .saturating_add(segment.len())
                    .saturating_sub(trailing_cr);
                if effective_len > self.max_line_bytes {
                    self.discard_buffer();
                    return Err(AgentError::FrameTooLarge {
                        limit: self.max_line_bytes,
                        observed: effective_len,
                    });
                }

                let mut assembled = std::mem::take(&mut self.buffer);
                assembled.extend_from_slice(segment);
                if assembled.last() == Some(&b'\r') {
                    assembled.pop();
                }
                if !assembled.is_empty() {
                    let line = String::from_utf8(assembled).map_err(|_| AgentError::InvalidUtf8)?;
                    lines.push(line);
                }
            }
        }

        if !rest.is_empty() {
            let next_len = self.buffer.len().saturating_add(rest.len());
            // Allow 1 extra byte only when the trailing byte is `\r` awaiting a split `\n`.
            let allowed = if rest.last() == Some(&b'\r') {
                self.max_line_bytes.saturating_add(1)
            } else {
                self.max_line_bytes
            };
            if next_len > allowed {
                self.discard_buffer();
                return Err(AgentError::FrameTooLarge {
                    limit: self.max_line_bytes,
                    observed: next_len,
                });
            }
            self.buffer.extend_from_slice(rest);
        }

        Ok(lines)
    }

    /// Flush any remaining bytes on clean EOF.
    pub fn finish(&mut self) -> Result<Option<String>, AgentError> {
        if self.buffer.is_empty() {
            return Ok(None);
        }
        let mut raw = std::mem::take(&mut self.buffer);
        if raw.last() == Some(&b'\r') {
            raw.pop();
        }
        if raw.len() > self.max_line_bytes {
            return Err(AgentError::FrameTooLarge {
                limit: self.max_line_bytes,
                observed: raw.len(),
            });
        }
        if raw.is_empty() {
            return Ok(None);
        }
        String::from_utf8(raw)
            .map(Some)
            .map_err(|_| AgentError::InvalidUtf8)
    }

    fn discard_buffer(&mut self) {
        self.buffer = Vec::new();
    }
}

fn strip_single_trailing_cr(bytes: &[u8]) -> &[u8] {
    bytes.strip_suffix(b"\r").unwrap_or(bytes)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn splits_crlf_and_lf_while_preserving_unicode_line_separators_across_chunks() {
        let mut framer = JsonLineFramer::new(1024);
        // Construct JSON containing raw UTF-8 U+2028 (\xE2\x80\xA8) and U+2029 (\xE2\x80\xA9)
        // split directly inside the 3-byte UTF-8 sequence across chunk boundaries.
        let line1 = "{\"text\":\"a\u{2028}b\u{2029}c\"}";
        let raw = format!("{line1}\r\n{{\"n\":2}}\n\n{{\"tail\":true}}");
        let bytes = raw.as_bytes();

        // Find the first byte of U+2028 (0xE2) and split right after it.
        let split1 = bytes
            .iter()
            .position(|&b| b == 0xE2)
            .expect("U+2028 start byte present")
            + 1;
        let split2 = split1 + 3; // mid-way through after U+2028

        let mut out = Vec::new();
        out.extend(framer.push(&bytes[..split1]).expect("chunk 1"));
        out.extend(framer.push(&bytes[split1..split2]).expect("chunk 2"));
        out.extend(framer.push(&bytes[split2..]).expect("chunk 3"));
        if let Some(last) = framer.finish().expect("eof remainder") {
            out.push(last);
        }

        assert_eq!(out, vec![line1, "{\"n\":2}", "{\"tail\":true}"]);
    }

    #[test]
    fn table_rejects_oversized_unterminated_and_invalid_utf8_fail_closed() {
        struct Case {
            name: &'static str,
            limit: usize,
            chunks: Vec<&'static [u8]>,
            expect_too_large: bool,
        }

        let cases = vec![
            Case {
                name: "exceeds limit mid-stream without newline",
                limit: 8,
                chunks: vec![b"12345", b"6789"],
                expect_too_large: true,
            },
            Case {
                name: "exceeds limit in single chunk with newline",
                limit: 8,
                chunks: vec![b"123456789\n"],
                expect_too_large: true,
            },
            Case {
                name: "invalid utf-8 sequence fails closed",
                limit: 64,
                chunks: vec![b"{\"bad\":\xff}\n"],
                expect_too_large: false,
            },
        ];

        for case in cases {
            let mut framer = JsonLineFramer::new(case.limit);
            let mut last_err = None;
            for chunk in case.chunks {
                if let Err(err) = framer.push(chunk) {
                    last_err = Some(err);
                    break;
                }
            }
            let err = last_err.unwrap_or_else(|| panic!("case `{}` should fail", case.name));
            if case.expect_too_large {
                assert!(
                    matches!(err, AgentError::FrameTooLarge { .. }),
                    "case `{}` expected FrameTooLarge, got {err:?}",
                    case.name
                );
            } else {
                assert!(
                    matches!(err, AgentError::InvalidUtf8),
                    "case `{}` expected InvalidUtf8, got {err:?}",
                    case.name
                );
            }
            assert_eq!(
                framer.buffered_len(),
                0,
                "case `{}` must discard buffered bytes on error",
                case.name
            );
        }
    }

    #[test]
    fn strips_single_trailing_cr_only_and_allows_exact_limit_with_crlf() {
        let mut framer = JsonLineFramer::new(8);
        let frames = framer.push(b"12345678\r\n").expect("exact limit with CRLF");
        assert_eq!(frames, vec!["12345678"]);

        let frames2 = framer.push(b"abc\r\r\n").expect("double cr");
        assert_eq!(frames2, vec!["abc\r"]);
    }

    mod prop_tests {
        use super::*;
        use proptest::prelude::*;

        proptest! {
            #![proptest_config(ProptestConfig::with_cases(64))]

            #[test]
            fn prop_roundtrips_arbitrary_utf8_lines_across_chunk_boundaries(
                lines in proptest::collection::vec("[^\\n\\r]{1,64}", 0..8),
                splits in proptest::collection::vec(1usize..16, 1..16),
            ) {
                let raw = lines
                    .iter()
                    .map(|l| format!("{l}\n"))
                    .collect::<String>();
                let bytes = raw.as_bytes();

                let mut framer = JsonLineFramer::new(1024);
                let mut out = Vec::new();
                let mut pos = 0usize;
                let mut split_idx = 0usize;
                while pos < bytes.len() {
                    let step = splits[split_idx % splits.len()];
                    split_idx += 1;
                    let end = (pos + step).min(bytes.len());
                    out.extend(framer.push(&bytes[pos..end]).expect("valid chunk"));
                    pos = end;
                }
                if let Some(tail) = framer.finish().expect("valid finish") {
                    out.push(tail);
                }
                prop_assert_eq!(out, lines);
            }

            #[test]
            fn prop_oversized_single_line_always_fails_closed(
                limit in 1usize..64,
                extra in 1usize..64,
            ) {
                let len = limit + extra;
                let payload = vec![b'a'; len];
                let mut with_nl = payload.clone();
                with_nl.push(b'\n');

                let mut framer = JsonLineFramer::new(limit);
                let res = framer.push(&with_nl);
                prop_assert!(
                    matches!(res, Err(AgentError::FrameTooLarge { .. })),
                    "expected FrameTooLarge, got {res:?}"
                );
                prop_assert_eq!(framer.buffered_len(), 0);
            }
        }
    }
}
