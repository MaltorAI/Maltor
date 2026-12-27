use maltor_contract::desktop::DesktopBeforeQuitStatus;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloseAction {
    HideToTray,
    AllowClose,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QuitDecision {
    ProceedImmediate,
    NeedsConfirmation(DesktopBeforeQuitStatus),
    AlreadyQuitting,
}

/// Single shell authority coordinating close-to-tray, explicit quit requests, blocking-work
/// confirmation guards (DI-03), and idempotent daemon cleanup.
#[derive(Debug)]
pub struct QuitCoordinator {
    before_quit_status: DesktopBeforeQuitStatus,
    quit_approved: bool,
    confirmation_pending: bool,
    cleanup_started: bool,
    cleanup_completed: bool,
}

impl Default for QuitCoordinator {
    fn default() -> Self {
        Self::new()
    }
}

impl QuitCoordinator {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            before_quit_status: DesktopBeforeQuitStatus {
                has_blocking_work: false,
                reason: None,
            },
            quit_approved: false,
            confirmation_pending: false,
            cleanup_started: false,
            cleanup_completed: false,
        }
    }

    pub fn set_before_quit_status(&mut self, status: DesktopBeforeQuitStatus) {
        self.before_quit_status = if status.has_blocking_work {
            DesktopBeforeQuitStatus {
                has_blocking_work: true,
                reason: status
                    .reason
                    .map(|r| r.trim().to_owned())
                    .filter(|r| !r.is_empty()),
            }
        } else {
            DesktopBeforeQuitStatus {
                has_blocking_work: false,
                reason: None,
            }
        };
    }

    #[must_use]
    pub const fn before_quit_status(&self) -> &DesktopBeforeQuitStatus {
        &self.before_quit_status
    }

    /// Clicking the window close button hides to tray unless an explicit quit was approved.
    #[must_use]
    pub const fn on_window_close_requested(&self) -> CloseAction {
        if self.quit_approved {
            CloseAction::AllowClose
        } else {
            CloseAction::HideToTray
        }
    }

    /// Evaluates an explicit quit request (App Menu Quit, Tray Quit, or OS `ExitRequested`).
    pub fn request_quit(&mut self) -> QuitDecision {
        if self.quit_approved {
            return QuitDecision::AlreadyQuitting;
        }
        if self.before_quit_status.has_blocking_work {
            self.confirmation_pending = true;
            return QuitDecision::NeedsConfirmation(self.before_quit_status.clone());
        }
        self.quit_approved = true;
        QuitDecision::ProceedImmediate
    }

    /// Approves a pending quit after the user confirmed the blocking-work dialog.
    pub fn confirm_quit(&mut self) -> bool {
        self.confirmation_pending = false;
        self.quit_approved = true;
        true
    }

    /// Cancels a pending blocking-work quit dialog and returns the shell to normal operation.
    pub fn cancel_quit(&mut self) {
        self.confirmation_pending = false;
    }

    #[must_use]
    pub const fn is_quitting(&self) -> bool {
        self.quit_approved
    }

    #[must_use]
    pub const fn is_confirmation_pending(&self) -> bool {
        self.confirmation_pending
    }

    /// Returns `true` only on the first call to guarantee daemon shutdown runs once.
    pub fn mark_cleanup_started(&mut self) -> bool {
        if self.cleanup_started {
            return false;
        }
        self.cleanup_started = true;
        true
    }

    pub fn mark_cleanup_completed(&mut self) {
        self.cleanup_completed = true;
    }

    #[must_use]
    pub const fn is_cleanup_completed(&self) -> bool {
        self.cleanup_completed
    }

    pub fn reset_renderer_state(&mut self) {
        self.before_quit_status = DesktopBeforeQuitStatus {
            has_blocking_work: false,
            reason: None,
        };
    }
}
