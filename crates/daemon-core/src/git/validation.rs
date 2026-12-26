use std::path::{Component, Path, PathBuf};

use crate::git::errors::GitError;

/// Validate a Git branch or ref name per `git-check-ref-format` safety rules,
/// strictly blocking leading `-` option injection and control characters.
pub fn validate_git_ref_name(name: &str) -> Result<(), GitError> {
    if name.is_empty() {
        return Err(GitError::InvalidRef {
            value: name.to_owned(),
            reason: "ref name must not be empty".to_owned(),
        });
    }
    if name.starts_with('-') {
        return Err(GitError::InvalidRef {
            value: name.to_owned(),
            reason: "ref name must not start with '-' (option injection)".to_owned(),
        });
    }
    if name == "@" {
        return Err(GitError::InvalidRef {
            value: name.to_owned(),
            reason: "ref name must not be bare '@'".to_owned(),
        });
    }
    if name.starts_with('/') || name.ends_with('/') || name.ends_with('.') {
        return Err(GitError::InvalidRef {
            value: name.to_owned(),
            reason: "ref name must not start/end with '/' or end with '.'".to_owned(),
        });
    }
    if name.contains("..") || name.contains("@{") || name.contains("//") {
        return Err(GitError::InvalidRef {
            value: name.to_owned(),
            reason: "ref name contains forbidden sequence ('..', '@{', or '//')".to_owned(),
        });
    }
    if name.chars().any(|c| {
        c.is_control()
            || c.is_whitespace()
            || matches!(c, '\0' | '~' | '^' | ':' | '?' | '*' | '[' | '\\')
    }) {
        return Err(GitError::InvalidRef {
            value: name.to_owned(),
            reason: "ref name contains forbidden characters".to_owned(),
        });
    }
    for segment in name.split('/') {
        if segment.is_empty() || segment.starts_with('.') || segment.ends_with(".lock") {
            return Err(GitError::InvalidRef {
                value: name.to_owned(),
                reason: "ref path segment must not be empty, start with '.', or end with '.lock'"
                    .to_owned(),
            });
        }
    }
    Ok(())
}

/// Validate a commit-ish expression (`HEAD`, SHA, branch/tag name, `HEAD~1`, etc.)
/// while strictly rejecting leading `-` option injection, control chars, and whitespace.
pub fn validate_commit_ish(rev: &str) -> Result<(), GitError> {
    if rev.is_empty() {
        return Err(GitError::InvalidRef {
            value: rev.to_owned(),
            reason: "commit-ish must not be empty".to_owned(),
        });
    }
    if rev.starts_with('-') {
        return Err(GitError::InvalidRef {
            value: rev.to_owned(),
            reason: "commit-ish must not start with '-' (option injection)".to_owned(),
        });
    }
    if rev.contains("..") || rev.contains("@{") {
        return Err(GitError::InvalidRef {
            value: rev.to_owned(),
            reason: "commit-ish must not contain range or reflog syntax".to_owned(),
        });
    }
    if rev
        .chars()
        .any(|c| c.is_control() || c.is_whitespace() || c == '\0' || c == '\\')
    {
        return Err(GitError::InvalidRef {
            value: rev.to_owned(),
            reason: "commit-ish contains forbidden control, whitespace, or backslash characters"
                .to_owned(),
        });
    }
    Ok(())
}

/// Validate that `target` resolves strictly inside `root` without `..` traversal,
/// symlink escape, control characters, or leading `-` path components.
pub fn validate_worktree_path(root: &Path, target: &Path) -> Result<PathBuf, GitError> {
    let raw_str = target.to_string_lossy();
    if raw_str.is_empty() || raw_str.chars().any(|c| c.is_control() || c == '\0') {
        return Err(GitError::InvalidPath {
            reason: "worktree path must not be empty or contain control characters".to_owned(),
        });
    }

    let canonical_root =
        normalize_canonical_path(root.canonicalize().map_err(|err| GitError::InvalidPath {
            reason: format!("worktree root '{}' is inaccessible: {err}", root.display()),
        })?);
    if !canonical_root.is_dir() {
        return Err(GitError::InvalidPath {
            reason: format!(
                "worktree root '{}' is not a directory",
                canonical_root.display()
            ),
        });
    }

    for component in target.components() {
        if matches!(component, Component::ParentDir) {
            return Err(GitError::InvalidPath {
                reason: "worktree path must not contain '..' traversal segments".to_owned(),
            });
        }
    }

    let candidate = if target.is_absolute() {
        target.to_path_buf()
    } else {
        canonical_root.join(target)
    };

    // Walk up to the deepest existing ancestor and canonicalize it so symlinks cannot escape root.
    let mut existing = candidate.as_path();
    let mut tail_segments = Vec::new();
    while !existing.exists() {
        let Some(name) = existing.file_name() else {
            return Err(GitError::InvalidPath {
                reason: format!("worktree path '{}' has no existing root", target.display()),
            });
        };
        let name_str = name.to_string_lossy();
        if name_str.starts_with('-') {
            return Err(GitError::InvalidPath {
                reason: "worktree path segment must not start with '-'".to_owned(),
            });
        }
        tail_segments.push(name.to_os_string());
        let Some(parent) = existing.parent() else {
            return Err(GitError::InvalidPath {
                reason: format!(
                    "worktree path '{}' escapes filesystem root",
                    target.display()
                ),
            });
        };
        existing = parent;
    }

    let mut resolved =
        normalize_canonical_path(
            existing
                .canonicalize()
                .map_err(|err| GitError::InvalidPath {
                    reason: format!(
                        "failed to canonicalize worktree ancestor '{}': {err}",
                        existing.display()
                    ),
                })?,
        );
    for segment in tail_segments.into_iter().rev() {
        resolved.push(segment);
    }

    if !resolved.starts_with(&canonical_root) || resolved == canonical_root {
        return Err(GitError::InvalidPath {
            reason: format!(
                "worktree path '{}' must be strictly inside '{}'",
                resolved.display(),
                canonical_root.display()
            ),
        });
    }

    if let Some(leaf) = resolved.file_name()
        && leaf.to_string_lossy().starts_with('-')
    {
        return Err(GitError::InvalidPath {
            reason: "worktree directory name must not start with '-'".to_owned(),
        });
    }

    Ok(resolved)
}

/// Strips Win32 extended-length verbatim prefixes (`\\?\C:\...` / `\\?\UNC\...`) produced by
/// `std::fs::canonicalize` on Windows so Git for Windows (`git worktree add/remove`) receives
/// standard Win32 paths rather than rejecting `\\?\` arguments.
fn normalize_canonical_path(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        strip_windows_verbatim_prefix(path)
    }
    #[cfg(not(windows))]
    {
        path
    }
}

#[cfg(any(windows, test))]
fn strip_windows_verbatim_prefix(path: PathBuf) -> PathBuf {
    let Some(s) = path.to_str() else {
        return path;
    };
    if let Some(unc_rest) = s.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{unc_rest}"));
    }
    if let Some(drive_rest) = s.strip_prefix(r"\\?\")
        && drive_rest.as_bytes().get(1) == Some(&b':')
    {
        return PathBuf::from(drive_rest);
    }
    path
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_windows_verbatim_drive_and_unc_prefixes() {
        assert_eq!(
            strip_windows_verbatim_prefix(PathBuf::from(r"\\?\C:\Users\runner\worktrees\wt1")),
            PathBuf::from(r"C:\Users\runner\worktrees\wt1")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(PathBuf::from(r"\\?\UNC\srv\share\wt1")),
            PathBuf::from(r"\\srv\share\wt1")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(PathBuf::from("/tmp/worktrees/wt1")),
            PathBuf::from("/tmp/worktrees/wt1")
        );
    }
}
