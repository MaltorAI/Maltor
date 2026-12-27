//! Core business domains, runtime lifecycle, storage, and host infrastructure adapters for Maltor daemon.

pub mod domains;
pub mod git;
pub mod proxy;
pub mod pty;
pub mod runtime;
pub mod secrets;
pub mod spawner;
pub mod storage;
pub mod time;

pub use maltor_process::ProcessRegistry;
