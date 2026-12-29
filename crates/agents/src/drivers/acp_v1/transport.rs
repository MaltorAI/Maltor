//! Live ACP v1 stdio line transport adapter backed by [`JsonLineFramer`] and [`SecretRedactor`].
//!
//! Bridges `tokio::io::{AsyncRead, AsyncWrite}` via `tokio_util::compat` into
//! `agent_client_protocol::Lines`, ensuring every incoming frame enforces the pure UTF-8 `\n`
//! framer & hard byte cap and every wire trace callback receives secret-redacted text.

use std::collections::VecDeque;
use std::io;
use std::pin::Pin;
use std::task::{Context, Poll};

use agent_client_protocol::Lines;
use futures::{AsyncRead, AsyncWrite, Sink, Stream};
use tokio_util::compat::{Compat, TokioAsyncReadCompatExt, TokioAsyncWriteCompatExt};

use crate::driver::{WireDirection, WireTraceHook};
use crate::framing::JsonLineFramer;
use crate::security::SecretRedactor;
use crate::spawner::{BoxedAsyncRead, BoxedAsyncWrite};

const READ_CHUNK_SIZE: usize = 8192;

/// `futures::Stream` adapter reading child `stdout` strictly through [`JsonLineFramer`].
pub(super) struct JsonLineReaderStream<R> {
    reader: R,
    framer: JsonLineFramer,
    pending: VecDeque<String>,
    read_buf: [u8; READ_CHUNK_SIZE],
    eof_reached: bool,
    redactor: SecretRedactor,
    wire_trace: Option<WireTraceHook>,
}

impl<R> JsonLineReaderStream<R> {
    fn new(
        reader: R,
        max_line_bytes: usize,
        redactor: SecretRedactor,
        wire_trace: Option<WireTraceHook>,
    ) -> Self {
        Self {
            reader,
            framer: JsonLineFramer::new(max_line_bytes),
            pending: VecDeque::new(),
            read_buf: [0u8; READ_CHUNK_SIZE],
            eof_reached: false,
            redactor,
            wire_trace,
        }
    }

    fn emit_trace(&self, line: &str) {
        if let Some(hook) = &self.wire_trace {
            let redacted = self.redactor.redact(line);
            hook(WireDirection::Incoming, &redacted);
        }
    }
}

impl<R: AsyncRead + Unpin> Stream for JsonLineReaderStream<R> {
    type Item = io::Result<String>;

    fn poll_next(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        let this = self.get_mut();

        if let Some(line) = this.pending.pop_front() {
            this.emit_trace(&line);
            return Poll::Ready(Some(Ok(line)));
        }

        if this.eof_reached {
            return Poll::Ready(None);
        }

        loop {
            match Pin::new(&mut this.reader).poll_read(cx, &mut this.read_buf) {
                Poll::Pending => return Poll::Pending,
                Poll::Ready(Err(err)) => {
                    this.eof_reached = true;
                    return Poll::Ready(Some(Err(err)));
                }
                Poll::Ready(Ok(0)) => {
                    this.eof_reached = true;
                    return match this.framer.finish() {
                        Ok(Some(line)) => {
                            this.emit_trace(&line);
                            Poll::Ready(Some(Ok(line)))
                        }
                        Ok(None) => Poll::Ready(None),
                        Err(err) => Poll::Ready(Some(Err(io::Error::new(
                            io::ErrorKind::InvalidData,
                            err.to_string(),
                        )))),
                    };
                }
                Poll::Ready(Ok(n)) => match this.framer.push(&this.read_buf[..n]) {
                    Ok(lines) => {
                        this.pending.extend(lines);
                        if let Some(line) = this.pending.pop_front() {
                            this.emit_trace(&line);
                            return Poll::Ready(Some(Ok(line)));
                        }
                    }
                    Err(err) => {
                        this.eof_reached = true;
                        return Poll::Ready(Some(Err(io::Error::new(
                            io::ErrorKind::InvalidData,
                            err.to_string(),
                        ))));
                    }
                },
            }
        }
    }
}

/// `futures::Sink` adapter writing NDJSON lines to child `stdin` with redacted wire tracing.
pub(super) struct JsonLineWriterSink<W> {
    writer: W,
    buf: Vec<u8>,
    written: usize,
    closing: bool,
    redactor: SecretRedactor,
    wire_trace: Option<WireTraceHook>,
}

impl<W> JsonLineWriterSink<W> {
    fn new(writer: W, redactor: SecretRedactor, wire_trace: Option<WireTraceHook>) -> Self {
        Self {
            writer,
            buf: Vec::new(),
            written: 0,
            closing: false,
            redactor,
            wire_trace,
        }
    }
}

impl<W: AsyncWrite + Unpin> Sink<String> for JsonLineWriterSink<W> {
    type Error = io::Error;

    fn poll_ready(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        self.poll_flush(cx)
    }

    fn start_send(self: Pin<&mut Self>, line: String) -> Result<(), Self::Error> {
        if line.contains('\n') || line.contains('\r') {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "outgoing JSONL frame contains embedded newline",
            ));
        }
        let this = self.get_mut();
        if let Some(hook) = &this.wire_trace {
            let redacted = this.redactor.redact(&line);
            hook(WireDirection::Outgoing, &redacted);
        }
        this.buf = line.into_bytes();
        this.buf.push(b'\n');
        this.written = 0;
        Ok(())
    }

    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        let this = self.get_mut();
        while this.written < this.buf.len() {
            match Pin::new(&mut this.writer).poll_write(cx, &this.buf[this.written..]) {
                Poll::Pending => return Poll::Pending,
                Poll::Ready(Err(err)) => return Poll::Ready(Err(err)),
                Poll::Ready(Ok(0)) => {
                    return Poll::Ready(Err(io::Error::from(io::ErrorKind::WriteZero)));
                }
                Poll::Ready(Ok(n)) => {
                    this.written += n;
                }
            }
        }
        this.buf.clear();
        this.written = 0;
        Pin::new(&mut this.writer).poll_flush(cx)
    }

    fn poll_close(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        if !self.closing {
            match self.as_mut().poll_flush(cx) {
                Poll::Pending => return Poll::Pending,
                Poll::Ready(Err(err)) => return Poll::Ready(Err(err)),
                Poll::Ready(Ok(())) => {
                    self.closing = true;
                }
            }
        }
        Pin::new(&mut self.get_mut().writer).poll_close(cx)
    }
}

/// Construct an `agent_client_protocol::Lines` transport wired through [`JsonLineFramer`]
/// and [`SecretRedactor`].
pub(super) fn build_lines_transport(
    stdin: BoxedAsyncWrite,
    stdout: BoxedAsyncRead,
    max_line_bytes: usize,
    redactor: SecretRedactor,
    wire_trace: Option<WireTraceHook>,
) -> Lines<JsonLineWriterSink<Compat<BoxedAsyncWrite>>, JsonLineReaderStream<Compat<BoxedAsyncRead>>>
{
    let outgoing =
        JsonLineWriterSink::new(stdin.compat_write(), redactor.clone(), wire_trace.clone());
    let incoming = JsonLineReaderStream::new(stdout.compat(), max_line_bytes, redactor, wire_trace);
    Lines::new(outgoing, incoming)
}
