use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::{Deserialize, Serialize};
use tokio::sync::{broadcast, mpsc, watch};
use uuid::Uuid;

use crate::pty::errors::PtyError;

pub const MIN_COLS: u16 = 2;
pub const MAX_COLS: u16 = 500;
pub const MIN_ROWS: u16 = 1;
pub const MAX_ROWS: u16 = 200;
pub const DEFAULT_COLS: u16 = 80;
pub const DEFAULT_ROWS: u16 = 24;
pub const DEFAULT_MAX_PTYS: usize = 32;

const WRITER_CHANNEL_CAPACITY: usize = 256;
const DATA_BROADCAST_CAPACITY: usize = 1024;
const EXIT_BROADCAST_CAPACITY: usize = 256;
const READER_DRAIN_WAIT: Duration = Duration::from_millis(1_000);
const REAP_WAIT_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, Default)]
pub struct PtyCreateOptions {
    pub cols: Option<u16>,
    pub rows: Option<u16>,
    pub cwd: Option<PathBuf>,
    pub shell: Option<String>,
    pub args: Vec<String>,
    pub env: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtySessionInfo {
    pub pty_id: String,
    pub pid: Option<u32>,
    pub cols: u16,
    pub rows: u16,
    pub shell: String,
    pub cwd: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyDataEvent {
    pub pty_id: String,
    pub data: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyExitEvent {
    pub pty_id: String,
    pub exit_code: u32,
    pub signal: Option<String>,
}

#[derive(Debug, Clone, Copy)]
pub struct PtyPoolOptions {
    pub max_ptys: usize,
}

impl Default for PtyPoolOptions {
    fn default() -> Self {
        Self {
            max_ptys: DEFAULT_MAX_PTYS,
        }
    }
}

struct ManagedPty {
    info: PtySessionInfo,
    master: Arc<Mutex<Box<dyn MasterPty + Send>>>,
    writer_tx: mpsc::Sender<Vec<u8>>,
    killer: Arc<Mutex<Box<dyn ChildKiller + Send + Sync>>>,
    destroyed: Arc<AtomicBool>,
    reaped_rx: watch::Receiver<bool>,
}

struct PoolState {
    sessions: BTreeMap<String, ManagedPty>,
    reserved_slots: usize,
}

struct SlotReservation {
    state: Arc<Mutex<PoolState>>,
    committed: bool,
}

impl SlotReservation {
    fn commit(mut self) {
        self.committed = true;
    }
}

impl Drop for SlotReservation {
    fn drop(&mut self) {
        if !self.committed
            && let Ok(mut guard) = self.state.lock()
        {
            guard.reserved_slots = guard.reserved_slots.saturating_sub(1);
        }
    }
}

#[derive(Clone)]
pub struct PtyPool {
    max_ptys: usize,
    state: Arc<Mutex<PoolState>>,
    data_tx: broadcast::Sender<PtyDataEvent>,
    exit_tx: broadcast::Sender<PtyExitEvent>,
}

impl PtyPool {
    pub fn new(options: PtyPoolOptions) -> Self {
        let (data_tx, _) = broadcast::channel(DATA_BROADCAST_CAPACITY);
        let (exit_tx, _) = broadcast::channel(EXIT_BROADCAST_CAPACITY);
        Self {
            max_ptys: options.max_ptys,
            state: Arc::new(Mutex::new(PoolState {
                sessions: BTreeMap::new(),
                reserved_slots: 0,
            })),
            data_tx,
            exit_tx,
        }
    }

    pub async fn create(&self, options: PtyCreateOptions) -> Result<PtySessionInfo, PtyError> {
        let cols = validate_dimension(
            "cols",
            options.cols.unwrap_or(DEFAULT_COLS),
            MIN_COLS,
            MAX_COLS,
        )?;
        let rows = validate_dimension(
            "rows",
            options.rows.unwrap_or(DEFAULT_ROWS),
            MIN_ROWS,
            MAX_ROWS,
        )?;

        // Atomically reserve a capacity slot before spawning on a blocking thread so concurrent
        // `create` calls cannot overshoot `max_ptys`.
        let reservation = {
            let mut guard = self.state.lock().map_err(|_| PtyError::OperationFailed {
                reason: "PTY pool state lock poisoned".to_owned(),
            })?;
            if guard.sessions.len() + guard.reserved_slots >= self.max_ptys {
                return Err(PtyError::CapacityReached {
                    max_ptys: self.max_ptys,
                });
            }
            guard.reserved_slots += 1;
            SlotReservation {
                state: Arc::clone(&self.state),
                committed: false,
            }
        };

        let shell = options.shell.unwrap_or_else(resolve_default_shell);
        let cwd_opt = options.cwd;
        let args = options.args;
        let extra_env = options.env;
        let pty_id = Uuid::new_v4().to_string();

        let pty_id_spawn = pty_id.clone();
        let shell_spawn = shell.clone();
        let state_ref = Arc::clone(&self.state);
        let data_tx = self.data_tx.clone();
        let exit_tx = self.exit_tx.clone();

        tokio::task::spawn_blocking(move || -> Result<PtySessionInfo, PtyError> {
            let cwd_spawn = match cwd_opt {
                Some(path) => path,
                None => std::env::current_dir().map_err(|err| PtyError::OperationFailed {
                    reason: format!("failed to resolve current working directory: {err}"),
                })?,
            };

            let pty_system = native_pty_system();
            let pair = pty_system
                .openpty(PtySize {
                    rows,
                    cols,
                    pixel_width: 0,
                    pixel_height: 0,
                })
                .map_err(|err| PtyError::OperationFailed {
                    reason: format!("failed to open PTY pair: {err}"),
                })?;

            let mut cmd = CommandBuilder::new(&shell_spawn);
            cmd.args(&args);
            cmd.cwd(&cwd_spawn);
            cmd.env("TERM", "xterm-256color");
            for (k, v) in extra_env {
                cmd.env(k, v);
            }

            let child = pair
                .slave
                .spawn_command(cmd)
                .map_err(|err| PtyError::OperationFailed {
                    reason: format!("failed to spawn PTY command '{shell_spawn}': {err}"),
                })?;
            let pid = child.process_id();
            let killer = Arc::new(Mutex::new(child.clone_killer()));
            // Dropping the parent's slave handle immediately ensures master reads receive EOF/EIO
            // as soon as the child exits.
            drop(pair.slave);

            struct PtyIoHandles {
                writer_tx: mpsc::Sender<Vec<u8>>,
                reader_done_rx: std::sync::mpsc::Receiver<()>,
                reaped_tx: watch::Sender<bool>,
                reaped_rx: watch::Receiver<bool>,
                destroyed: Arc<AtomicBool>,
            }

            let setup = (|| -> Result<PtyIoHandles, PtyError> {
                let reader =
                    pair.master
                        .try_clone_reader()
                        .map_err(|err| PtyError::OperationFailed {
                            reason: format!("failed to clone PTY reader: {err}"),
                        })?;
                let writer =
                    pair.master
                        .take_writer()
                        .map_err(|err| PtyError::OperationFailed {
                            reason: format!("failed to acquire PTY writer: {err}"),
                        })?;

                let (writer_tx, writer_rx) = mpsc::channel::<Vec<u8>>(WRITER_CHANNEL_CAPACITY);
                let (reader_done_tx, reader_done_rx) = std::sync::mpsc::sync_channel::<()>(1);
                let (reaped_tx, reaped_rx) = watch::channel(false);
                let destroyed = Arc::new(AtomicBool::new(false));

                spawn_writer_thread(writer, writer_rx, &pty_id_spawn)?;
                spawn_reader_thread(reader, pty_id_spawn.clone(), data_tx, reader_done_tx)?;
                Ok(PtyIoHandles {
                    writer_tx,
                    reader_done_rx,
                    reaped_tx,
                    reaped_rx,
                    destroyed,
                })
            })();

            let PtyIoHandles {
                writer_tx,
                reader_done_rx,
                reaped_tx,
                reaped_rx,
                destroyed,
            } = match setup {
                Ok(parts) => parts,
                Err(err) => {
                    if let Ok(mut guard) = killer.lock() {
                        let _ = guard.kill();
                    }
                    return Err(err);
                }
            };

            let info = PtySessionInfo {
                pty_id: pty_id_spawn.clone(),
                pid,
                cols,
                rows,
                shell: shell_spawn,
                cwd: cwd_spawn,
            };

            let managed = ManagedPty {
                info: info.clone(),
                master: Arc::new(Mutex::new(pair.master)),
                writer_tx,
                killer: Arc::clone(&killer),
                destroyed: Arc::clone(&destroyed),
                reaped_rx,
            };

            // Insert into `sessions` BEFORE spawning the waiter thread so a child that exits
            // immediately can never run `sessions.remove(&pty_id)` prior to `sessions.insert`.
            {
                let mut guard = state_ref.lock().map_err(|_| {
                    if let Ok(mut k) = killer.lock() {
                        let _ = k.kill();
                    }
                    PtyError::OperationFailed {
                        reason: "PTY pool state lock poisoned".to_owned(),
                    }
                })?;
                guard.reserved_slots = guard.reserved_slots.saturating_sub(1);
                guard.sessions.insert(pty_id_spawn.clone(), managed);
            }
            reservation.commit();

            if let Err(err) = spawn_waiter_thread(
                child,
                pty_id_spawn.clone(),
                Arc::clone(&state_ref),
                destroyed,
                reader_done_rx,
                reaped_tx,
                exit_tx,
            ) {
                if let Ok(mut guard) = state_ref.lock() {
                    guard.sessions.remove(&pty_id_spawn);
                }
                if let Ok(mut k) = killer.lock() {
                    let _ = k.kill();
                }
                return Err(err);
            }

            Ok(info)
        })
        .await
        .map_err(|err| PtyError::OperationFailed {
            reason: format!("PTY spawn task failed: {err}"),
        })?
    }

    pub async fn write(&self, pty_id: &str, data: impl Into<Vec<u8>>) -> Result<(), PtyError> {
        let writer_tx = {
            let guard = self.state.lock().map_err(|_| PtyError::OperationFailed {
                reason: "PTY pool state lock poisoned".to_owned(),
            })?;
            guard
                .sessions
                .get(pty_id)
                .map(|entry| entry.writer_tx.clone())
                .ok_or_else(|| PtyError::SessionNotFound {
                    pty_id: pty_id.to_owned(),
                })?
        };

        writer_tx
            .send(data.into())
            .await
            .map_err(|_| PtyError::OperationFailed {
                reason: format!("PTY session '{pty_id}' writer channel closed"),
            })
    }

    pub async fn resize(&self, pty_id: &str, cols: u16, rows: u16) -> Result<(), PtyError> {
        let valid_cols = validate_dimension("cols", cols, MIN_COLS, MAX_COLS)?;
        let valid_rows = validate_dimension("rows", rows, MIN_ROWS, MAX_ROWS)?;

        let master = {
            let guard = self.state.lock().map_err(|_| PtyError::OperationFailed {
                reason: "PTY pool state lock poisoned".to_owned(),
            })?;
            guard
                .sessions
                .get(pty_id)
                .map(|entry| Arc::clone(&entry.master))
                .ok_or_else(|| PtyError::SessionNotFound {
                    pty_id: pty_id.to_owned(),
                })?
        };

        tokio::task::spawn_blocking(move || -> Result<(), PtyError> {
            let guard = master.lock().map_err(|_| PtyError::OperationFailed {
                reason: "PTY master lock poisoned".to_owned(),
            })?;
            guard
                .resize(PtySize {
                    rows: valid_rows,
                    cols: valid_cols,
                    pixel_width: 0,
                    pixel_height: 0,
                })
                .map_err(|err| PtyError::OperationFailed {
                    reason: format!("failed to resize PTY: {err}"),
                })
        })
        .await
        .map_err(|err| PtyError::OperationFailed {
            reason: format!("PTY resize task failed: {err}"),
        })??;

        if let Ok(mut guard) = self.state.lock()
            && let Some(entry) = guard.sessions.get_mut(pty_id)
        {
            entry.info.cols = valid_cols;
            entry.info.rows = valid_rows;
        }

        Ok(())
    }

    pub async fn destroy(&self, pty_id: &str) -> Result<bool, PtyError> {
        let entry = {
            let mut guard = self.state.lock().map_err(|_| PtyError::OperationFailed {
                reason: "PTY pool state lock poisoned".to_owned(),
            })?;
            guard.sessions.remove(pty_id)
        };

        let Some(entry) = entry else {
            return Ok(false);
        };

        entry.destroyed.store(true, Ordering::Release);
        drop(entry.writer_tx);

        let killer = Arc::clone(&entry.killer);
        let _ = tokio::task::spawn_blocking(move || {
            if let Ok(mut guard) = killer.lock() {
                let _ = guard.kill();
            }
        })
        .await;

        let mut reaped_rx = entry.reaped_rx;
        let _ = tokio::time::timeout(REAP_WAIT_TIMEOUT, reaped_rx.wait_for(|done| *done)).await;
        drop(entry.master);

        Ok(true)
    }

    pub async fn destroy_all(&self) {
        let ids: Vec<String> = match self.state.lock() {
            Ok(guard) => guard.sessions.keys().cloned().collect(),
            Err(_) => Vec::new(),
        };

        for pty_id in ids {
            let _ = self.destroy(&pty_id).await;
        }
    }

    pub fn list(&self) -> Vec<PtySessionInfo> {
        match self.state.lock() {
            Ok(guard) => guard
                .sessions
                .values()
                .map(|entry| entry.info.clone())
                .collect(),
            Err(_) => Vec::new(),
        }
    }

    pub fn subscribe_data(&self) -> broadcast::Receiver<PtyDataEvent> {
        self.data_tx.subscribe()
    }

    pub fn subscribe_exit(&self) -> broadcast::Receiver<PtyExitEvent> {
        self.exit_tx.subscribe()
    }
}

fn validate_dimension(
    dimension: &'static str,
    value: u16,
    min: u16,
    max: u16,
) -> Result<u16, PtyError> {
    if !(min..=max).contains(&value) {
        return Err(PtyError::InvalidDimensions {
            dimension,
            value,
            min,
            max,
        });
    }
    Ok(value)
}

fn resolve_default_shell() -> String {
    #[cfg(windows)]
    {
        std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_owned())
    }
    #[cfg(not(windows))]
    {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_owned())
    }
}

fn spawn_writer_thread(
    mut writer: Box<dyn Write + Send>,
    mut rx: mpsc::Receiver<Vec<u8>>,
    pty_id: &str,
) -> Result<(), PtyError> {
    std::thread::Builder::new()
        .name(format!("maltor-pty-w-{}", &pty_id[..pty_id.len().min(8)]))
        .spawn(move || {
            while let Some(chunk) = rx.blocking_recv() {
                if writer.write_all(&chunk).is_err() {
                    break;
                }
                let _ = writer.flush();
            }
        })
        .map(|_| ())
        .map_err(|err| PtyError::OperationFailed {
            reason: format!("failed to spawn PTY writer thread: {err}"),
        })
}

fn spawn_reader_thread(
    mut reader: Box<dyn Read + Send>,
    pty_id: String,
    data_tx: broadcast::Sender<PtyDataEvent>,
    done_tx: std::sync::mpsc::SyncSender<()>,
) -> Result<(), PtyError> {
    std::thread::Builder::new()
        .name(format!("maltor-pty-r-{}", &pty_id[..pty_id.len().min(8)]))
        .spawn(move || {
            let mut buf = [0u8; 4096];
            let mut pending = Vec::<u8>::new();

            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        pending.extend_from_slice(&buf[..n]);
                        let decoded = drain_utf8_prefix(&mut pending);
                        if !decoded.is_empty() {
                            let _ = data_tx.send(PtyDataEvent {
                                pty_id: pty_id.clone(),
                                data: decoded,
                            });
                        }
                    }
                }
            }

            if !pending.is_empty() {
                let tail = String::from_utf8_lossy(&pending).into_owned();
                let _ = data_tx.send(PtyDataEvent { pty_id, data: tail });
            }
            let _ = done_tx.try_send(());
        })
        .map(|_| ())
        .map_err(|err| PtyError::OperationFailed {
            reason: format!("failed to spawn PTY reader thread: {err}"),
        })
}

fn spawn_waiter_thread(
    mut child: Box<dyn portable_pty::Child + Send + Sync>,
    pty_id: String,
    state: Arc<Mutex<PoolState>>,
    destroyed: Arc<AtomicBool>,
    reader_done_rx: std::sync::mpsc::Receiver<()>,
    reaped_tx: watch::Sender<bool>,
    exit_tx: broadcast::Sender<PtyExitEvent>,
) -> Result<(), PtyError> {
    std::thread::Builder::new()
        .name(format!("maltor-pty-e-{}", &pty_id[..pty_id.len().min(8)]))
        .spawn(move || {
            let status = child.wait();
            if let Ok(mut guard) = state.lock() {
                guard.sessions.remove(&pty_id);
            }
            let _ = reaped_tx.send(true);

            if destroyed.load(Ordering::Acquire) {
                return;
            }

            // Allow the reader thread to flush buffered child output before emitting PtyExitEvent.
            let _ = reader_done_rx.recv_timeout(READER_DRAIN_WAIT);

            let (exit_code, signal) = match status {
                Ok(exit) => (
                    exit.exit_code(),
                    exit.to_string()
                        .strip_prefix("Terminated by ")
                        .map(ToOwned::to_owned),
                ),
                Err(_) => (1, None),
            };
            let _ = exit_tx.send(PtyExitEvent {
                pty_id,
                exit_code,
                signal,
            });
        })
        .map(|_| ())
        .map_err(|err| PtyError::OperationFailed {
            reason: format!("failed to spawn PTY waiter thread: {err}"),
        })
}

/// Decode complete UTF-8 sequences from `pending`, retaining an incomplete trailing multi-byte
/// character for the next read chunk while replacing invalid byte sequences lossily.
fn drain_utf8_prefix(pending: &mut Vec<u8>) -> String {
    let mut out = String::new();
    let mut consumed = 0;

    while consumed < pending.len() {
        match std::str::from_utf8(&pending[consumed..]) {
            Ok(valid) => {
                out.push_str(valid);
                consumed = pending.len();
                break;
            }
            Err(err) => {
                let valid_len = err.valid_up_to();
                if valid_len > 0
                    && let Ok(valid) = std::str::from_utf8(&pending[consumed..consumed + valid_len])
                {
                    out.push_str(valid);
                    consumed += valid_len;
                }
                match err.error_len() {
                    Some(invalid_len) => {
                        out.push('\u{FFFD}');
                        consumed += invalid_len;
                    }
                    None => break,
                }
            }
        }
    }

    if consumed > 0 {
        pending.drain(..consumed);
    }
    out
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::time::Duration;

    use super::*;

    #[tokio::test]
    async fn rejects_out_of_range_dimensions_and_capacity_overflow() {
        let pool = PtyPool::new(PtyPoolOptions { max_ptys: 1 });
        let invalid_dims = [(1, 24), (501, 24), (80, 0), (80, 201)];
        for (cols, rows) in invalid_dims {
            let err = pool
                .create(PtyCreateOptions {
                    cols: Some(cols),
                    rows: Some(rows),
                    ..Default::default()
                })
                .await
                .expect_err("out-of-range dimensions must fail");
            assert!(matches!(err, PtyError::InvalidDimensions { .. }));
        }

        let shell = if cfg!(windows) { "cmd.exe" } else { "/bin/sh" };
        let session = pool
            .create(PtyCreateOptions {
                shell: Some(shell.to_owned()),
                ..Default::default()
            })
            .await
            .expect("first pty created");

        let overflow = pool
            .create(PtyCreateOptions {
                shell: Some(shell.to_owned()),
                ..Default::default()
            })
            .await
            .expect_err("second pty must fail capacity");
        assert!(matches!(
            overflow,
            PtyError::CapacityReached { max_ptys: 1 }
        ));

        assert!(pool.destroy(&session.pty_id).await.unwrap());
        assert!(pool.list().is_empty());
    }

    #[tokio::test]
    async fn spawns_real_pty_handles_write_resize_and_natural_exit_cleanup() {
        let pool = PtyPool::new(PtyPoolOptions { max_ptys: 4 });
        let mut data_rx = pool.subscribe_data();
        let mut exit_rx = pool.subscribe_exit();

        let shell = if cfg!(windows) { "cmd.exe" } else { "/bin/sh" };
        let session = pool
            .create(PtyCreateOptions {
                cols: Some(80),
                rows: Some(24),
                shell: Some(shell.to_owned()),
                ..Default::default()
            })
            .await
            .unwrap();

        pool.resize(&session.pty_id, 100, 30).await.unwrap();
        let listed = pool.list();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].cols, 100);
        assert_eq!(listed[0].rows, 30);

        let cmd = if cfg!(windows) {
            "echo MALTOR_PTY_OK & exit 0\r\n"
        } else {
            "echo MALTOR_PTY_OK && exit 0\n"
        };
        pool.write(&session.pty_id, cmd.as_bytes()).await.unwrap();

        let mut output = String::new();
        let mut exit_event = None;
        let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
        while tokio::time::Instant::now() < deadline && exit_event.is_none() {
            tokio::select! {
                Ok(ev) = data_rx.recv() => {
                    if ev.pty_id == session.pty_id {
                        output.push_str(&ev.data);
                    }
                }
                Ok(ev) = exit_rx.recv() => {
                    if ev.pty_id == session.pty_id {
                        exit_event = Some(ev);
                    }
                }
                _ = tokio::time::sleep(Duration::from_millis(50)) => {}
            }
        }

        while let Ok(ev) = data_rx.try_recv() {
            if ev.pty_id == session.pty_id {
                output.push_str(&ev.data);
            }
        }

        let exited = exit_event.expect("natural exit should emit PtyExitEvent");
        assert_eq!(exited.exit_code, 0);
        assert!(output.contains("MALTOR_PTY_OK"), "got output: {output:?}");
        assert!(
            pool.list().is_empty(),
            "exited session must be auto-removed"
        );
    }

    #[tokio::test]
    async fn fast_exiting_ptys_never_leak_pool_slots() {
        let pool = PtyPool::new(PtyPoolOptions { max_ptys: 8 });
        let mut exit_rx = pool.subscribe_exit();
        let (shell, args) = if cfg!(windows) {
            (
                "cmd.exe",
                vec!["/C".to_owned(), "exit".to_owned(), "0".to_owned()],
            )
        } else {
            ("/bin/sh", vec!["-c".to_owned(), "exit 0".to_owned()])
        };

        let mut spawned_ids = std::collections::HashSet::new();
        for round in 0..5 {
            let mut tasks = Vec::new();
            for _ in 0..8 {
                let pool_ref = pool.clone();
                let sh = shell.to_owned();
                let a = args.clone();
                tasks.push(tokio::spawn(async move {
                    pool_ref
                        .create(PtyCreateOptions {
                            shell: Some(sh),
                            args: a,
                            ..Default::default()
                        })
                        .await
                }));
            }
            for task in tasks {
                let info = task
                    .await
                    .unwrap()
                    .unwrap_or_else(|e| panic!("round {round} create failed: {e}"));
                spawned_ids.insert(info.pty_id);
            }

            let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
            while !pool.list().is_empty() && tokio::time::Instant::now() < deadline {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            assert!(
                pool.list().is_empty(),
                "round {round} leaked PTY slots: {:?}",
                pool.list()
            );
        }

        assert_eq!(spawned_ids.len(), 40);
        let mut seen_exits = 0usize;
        let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
        while seen_exits < spawned_ids.len() && tokio::time::Instant::now() < deadline {
            match tokio::time::timeout(Duration::from_millis(100), exit_rx.recv()).await {
                Ok(Ok(ev)) if spawned_ids.contains(&ev.pty_id) => {
                    assert_eq!(ev.exit_code, 0);
                    seen_exits += 1;
                }
                _ => {}
            }
        }
        assert_eq!(
            seen_exits, 40,
            "expected exit event for all 40 fast-exiting PTYs"
        );
    }
}
