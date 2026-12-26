//! Controlled `git` CLI worktree and zero-dirty-tree `merge-tree` adapter.

mod errors;
mod runner;
mod validation;
mod worktree;

pub use errors::GitError;
pub use runner::{
    DEFAULT_GIT_TIMEOUT, GitCommandOutput, GitCommandRunner, GitCommandSpec, MAX_GIT_OUTPUT_BYTES,
    ManagedProcessGitRunner, NON_INTERACTIVE_GIT_ENV,
};
pub use validation::{validate_commit_ish, validate_git_ref_name, validate_worktree_path};
pub use worktree::{
    CreateWorktreeRequest, GitAdapter, MergeCheckOutcome, RemoveWorktreeRequest, WorktreeInfo,
    WorktreeStatus,
};
