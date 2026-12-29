//! Core business domains, runtime lifecycle, storage, loopback transport, and host infrastructure adapters for Maltor daemon.

pub mod domains;
pub mod git;
pub mod proxy;
pub mod pty;
pub mod runtime;
pub mod secrets;
pub mod spawner;
pub mod storage;
pub mod time;
pub mod transport;

pub use maltor_process::ProcessRegistry;
