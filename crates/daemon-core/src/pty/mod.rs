//! Multi-session `portable-pty` terminal pool with bounded capacity and blocking I/O isolation.

mod errors;
mod pool;

pub use errors::PtyError;
pub use pool::{
    DEFAULT_COLS, DEFAULT_MAX_PTYS, DEFAULT_ROWS, MAX_COLS, MAX_ROWS, MIN_COLS, MIN_ROWS,
    PtyCreateOptions, PtyDataEvent, PtyExitEvent, PtyPool, PtyPoolOptions, PtySessionInfo,
};
