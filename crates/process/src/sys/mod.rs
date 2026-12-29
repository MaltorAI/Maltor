use std::time::Duration;

#[cfg(unix)]
mod unix;
#[cfg(windows)]
mod windows;

#[cfg(unix)]
pub(crate) use unix::*;
#[cfg(windows)]
pub(crate) use windows::*;

#[cfg(unix)]
pub(crate) const KILL_POLL_INTERVAL: Duration = Duration::from_millis(25);
pub(crate) const MIN_SIGKILL_WAIT: Duration = Duration::from_millis(500);
pub(crate) const MAX_SIGKILL_WAIT: Duration = Duration::from_millis(1_000);

#[must_use]
pub(crate) fn bounded_force_kill_wait(grace: Duration) -> Duration {
    grace.clamp(MIN_SIGKILL_WAIT, MAX_SIGKILL_WAIT)
}
