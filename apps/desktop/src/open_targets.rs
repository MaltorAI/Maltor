use std::collections::VecDeque;
use std::path::Path;
use std::time::{Duration, Instant};

use maltor_contract::desktop::DesktopOpenTarget;

use crate::security::{
    MAX_URL_LENGTH, has_control_characters, parse_open_target, validate_deep_link_url,
};

pub const MAX_PENDING_OPEN_TARGETS: usize = 32;
/// Defense-in-depth window suppressing identical targets emitted by overlapping OS ingress paths.
pub const OPEN_TARGET_DEDUP_WINDOW: Duration = Duration::from_millis(500);
const MAX_RECENT_DEDUP_ENTRIES: usize = MAX_PENDING_OPEN_TARGETS * 2;

/// Bounded FIFO queue buffering validated deep links and file targets arriving before the
/// webview subscribes to `window.__MALTOR_DESKTOP__.onOpenTarget`.
#[derive(Debug, Default)]
pub struct OpenTargetQueue {
    pending: VecDeque<DesktopOpenTarget>,
    recent_targets: VecDeque<(DesktopOpenTarget, Instant)>,
    renderer_ready: bool,
}

impl OpenTargetQueue {
    #[must_use]
    pub fn new() -> Self {
        Self {
            pending: VecDeque::new(),
            recent_targets: VecDeque::new(),
            renderer_ready: false,
        }
    }

    /// Validates and enqueues a target when buffering, evicting the oldest entry past 32 items.
    /// Returns `true` if the target was valid and not suppressed as a recent duplicate.
    pub fn enqueue(&mut self, target: DesktopOpenTarget) -> bool {
        self.enqueue_at(target, Instant::now())
    }

    /// Deterministic clock variant of [`Self::enqueue`] for unit/contract testing.
    pub fn enqueue_at(&mut self, target: DesktopOpenTarget, now: Instant) -> bool {
        let Some(validated) = self.accept_unique(target, now) else {
            return false;
        };
        self.push_pending(validated);
        true
    }

    /// Validates a target and either returns it immediately when the renderer is ready,
    /// or buffers it in FIFO order (returning `None`) until `mark_renderer_ready()` runs.
    /// Suppresses identical targets arriving within [`OPEN_TARGET_DEDUP_WINDOW`].
    pub fn enqueue_or_deliver(&mut self, target: DesktopOpenTarget) -> Option<DesktopOpenTarget> {
        self.enqueue_or_deliver_at(target, Instant::now())
    }

    /// Deterministic clock variant of [`Self::enqueue_or_deliver`] for unit/contract testing.
    pub fn enqueue_or_deliver_at(
        &mut self,
        target: DesktopOpenTarget,
        now: Instant,
    ) -> Option<DesktopOpenTarget> {
        let validated = self.accept_unique(target, now)?;
        if self.renderer_ready {
            return Some(validated);
        }
        self.push_pending(validated);
        None
    }

    fn accept_unique(
        &mut self,
        target: DesktopOpenTarget,
        now: Instant,
    ) -> Option<DesktopOpenTarget> {
        let validated = sanitize_open_target(target)?;
        if self.is_recent_duplicate(&validated, now) {
            return None;
        }
        self.record_recent(&validated, now);
        Some(validated)
    }

    fn push_pending(&mut self, target: DesktopOpenTarget) {
        if self.pending.len() >= MAX_PENDING_OPEN_TARGETS {
            self.pending.pop_front();
        }
        self.pending.push_back(target);
    }

    /// Marks the renderer ready and drains all queued targets in FIFO order.
    pub fn mark_renderer_ready(&mut self) -> Vec<DesktopOpenTarget> {
        self.renderer_ready = true;
        self.pending.drain(..).collect()
    }

    /// Re-enables buffering when the renderer unmounts or reloads so no events are dropped.
    pub fn mark_renderer_not_ready(&mut self) {
        self.renderer_ready = false;
    }

    #[must_use]
    pub const fn is_renderer_ready(&self) -> bool {
        self.renderer_ready
    }

    #[must_use]
    pub fn pending_len(&self) -> usize {
        self.pending.len()
    }

    fn prune_expired(&mut self, now: Instant) {
        while let Some((_, seen_at)) = self.recent_targets.front() {
            if now.saturating_duration_since(*seen_at) >= OPEN_TARGET_DEDUP_WINDOW {
                self.recent_targets.pop_front();
            } else {
                break;
            }
        }
    }

    fn is_recent_duplicate(&mut self, target: &DesktopOpenTarget, now: Instant) -> bool {
        self.prune_expired(now);
        self.recent_targets.iter().any(|(seen, _)| seen == target)
    }

    fn record_recent(&mut self, target: &DesktopOpenTarget, now: Instant) {
        if self.recent_targets.len() >= MAX_RECENT_DEDUP_ENTRIES {
            self.recent_targets.pop_front();
        }
        self.recent_targets.push_back((target.clone(), now));
    }
}

/// Extracts validated `maltor://` URLs and existing file paths from CLI arguments (skipping `args[0]`).
pub fn extract_open_targets_from_args<F>(
    args: &[String],
    cwd: Option<&Path>,
    exists_fn: F,
) -> Vec<DesktopOpenTarget>
where
    F: Fn(&Path) -> bool,
{
    args.iter()
        .skip(1)
        .filter_map(|raw| parse_open_target(raw, cwd, &exists_fn))
        .collect()
}

/// Extracts only existing file-path targets from CLI arguments, leaving `maltor://` URLs to
/// `tauri-plugin-deep-link` so deep links are never double-enqueued across platforms.
pub fn extract_file_path_targets_from_args<F>(
    args: &[String],
    cwd: Option<&Path>,
    exists_fn: F,
) -> Vec<DesktopOpenTarget>
where
    F: Fn(&Path) -> bool,
{
    extract_open_targets_from_args(args, cwd, exists_fn)
        .into_iter()
        .filter(|target| matches!(target, DesktopOpenTarget::Path { .. }))
        .collect()
}

fn sanitize_open_target(target: DesktopOpenTarget) -> Option<DesktopOpenTarget> {
    match target {
        DesktopOpenTarget::Url { url } => {
            let valid = validate_deep_link_url(&url).ok()?;
            Some(DesktopOpenTarget::Url { url: valid })
        }
        DesktopOpenTarget::Path { file_path } => {
            if has_control_characters(&file_path) {
                return None;
            }
            let trimmed = file_path.trim();
            if trimmed.is_empty() || trimmed.len() > MAX_URL_LENGTH {
                return None;
            }
            Some(DesktopOpenTarget::Path {
                file_path: trimmed.to_owned(),
            })
        }
    }
}
