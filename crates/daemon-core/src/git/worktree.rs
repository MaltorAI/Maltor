use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::git::errors::GitError;
use crate::git::runner::{
    DEFAULT_GIT_TIMEOUT, GitCommandOutput, GitCommandRunner, GitCommandSpec,
    ManagedProcessGitRunner,
};
use crate::git::validation::{validate_commit_ish, validate_git_ref_name, validate_worktree_path};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreateWorktreeRequest {
    pub repo_dir: PathBuf,
    pub worktree_root: PathBuf,
    pub worktree_path: PathBuf,
    pub branch: String,
    pub base_commit: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeInfo {
    pub path: PathBuf,
    pub branch: String,
    pub base_commit: String,
    pub head_commit: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeStatus {
    pub head_commit: String,
    pub is_clean: bool,
    pub dirty_files: Vec<String>,
    pub base_commit: Option<String>,
    pub commits_behind_base: u32,
    pub commits_ahead_of_base: u32,
    pub base_drifted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoveWorktreeRequest {
    pub repo_dir: PathBuf,
    pub worktree_root: PathBuf,
    pub worktree_path: PathBuf,
    pub branch: Option<String>,
    pub force: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum MergeCheckOutcome {
    Clean {
        tree_oid: String,
    },
    Conflicted {
        tree_oid: Option<String>,
        conflicting_files: Vec<String>,
    },
}

#[derive(Clone)]
pub struct GitAdapter {
    runner: Arc<dyn GitCommandRunner>,
    timeout: Duration,
    extra_env: BTreeMap<String, String>,
}

impl GitAdapter {
    pub fn new(runner: Arc<dyn GitCommandRunner>) -> Self {
        Self {
            runner,
            timeout: DEFAULT_GIT_TIMEOUT,
            extra_env: BTreeMap::new(),
        }
    }

    pub fn with_default_runner() -> Self {
        Self::new(Arc::new(ManagedProcessGitRunner::default()))
    }

    pub fn with_process_spawner(spawner: Arc<dyn maltor_process::ProcessSpawner>) -> Self {
        Self::new(Arc::new(ManagedProcessGitRunner::new(spawner)))
    }

    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    pub fn with_extra_env(mut self, env: BTreeMap<String, String>) -> Self {
        self.extra_env = env;
        self
    }

    pub async fn create_worktree(
        &self,
        req: CreateWorktreeRequest,
    ) -> Result<WorktreeInfo, GitError> {
        validate_git_ref_name(&req.branch)?;
        validate_commit_ish(&req.base_commit)?;
        let resolved_path =
            validate_worktree_path_async(req.worktree_root, req.worktree_path).await?;

        let rev_expr = format!("{}^{{commit}}", req.base_commit);
        let base_sha = self
            .run_git_ok(
                &req.repo_dir,
                vec!["rev-parse".into(), "--verify".into(), rev_expr],
            )
            .await?
            .stdout
            .trim()
            .to_owned();

        if base_sha.is_empty() {
            return Err(GitError::UnexpectedOutput {
                reason: "git rev-parse returned empty commit SHA".to_owned(),
            });
        }

        if let Some(parent) = resolved_path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }

        self.run_git_ok(
            &req.repo_dir,
            vec![
                "worktree".into(),
                "add".into(),
                "-b".into(),
                req.branch.clone(),
                "--".into(),
                resolved_path.to_string_lossy().into_owned(),
                base_sha.clone(),
            ],
        )
        .await?;

        Ok(WorktreeInfo {
            path: resolved_path,
            branch: req.branch,
            base_commit: base_sha.clone(),
            head_commit: base_sha,
        })
    }

    pub async fn worktree_status(
        &self,
        worktree_path: &Path,
        expected_base: Option<&str>,
    ) -> Result<WorktreeStatus, GitError> {
        let head_commit = self
            .run_git_ok(worktree_path, vec!["rev-parse".into(), "HEAD".into()])
            .await?
            .stdout
            .trim()
            .to_owned();

        let status_out = self
            .run_git_ok(
                worktree_path,
                vec!["status".into(), "--porcelain=v1".into(), "-z".into()],
            )
            .await?;
        let dirty_files = parse_porcelain_z_paths(&status_out.stdout);

        let (base_commit, commits_behind_base, commits_ahead_of_base) =
            if let Some(base) = expected_base {
                validate_commit_ish(base)?;
                let resolved_base = self
                    .run_git_ok(
                        worktree_path,
                        vec![
                            "rev-parse".into(),
                            "--verify".into(),
                            format!("{base}^{{commit}}"),
                        ],
                    )
                    .await?
                    .stdout
                    .trim()
                    .to_owned();

                let count_out = self
                    .run_git_ok(
                        worktree_path,
                        vec![
                            "rev-list".into(),
                            "--left-right".into(),
                            "--count".into(),
                            format!("{resolved_base}...HEAD"),
                        ],
                    )
                    .await?;
                let (behind, ahead) = parse_left_right_counts(&count_out.stdout)?;
                (Some(resolved_base), behind, ahead)
            } else {
                (None, 0, 0)
            };

        let is_clean = dirty_files.is_empty();
        let base_drifted = commits_behind_base > 0 || commits_ahead_of_base > 0;

        Ok(WorktreeStatus {
            head_commit,
            is_clean,
            dirty_files,
            base_commit,
            commits_behind_base,
            commits_ahead_of_base,
            base_drifted,
        })
    }

    pub async fn remove_worktree(&self, req: RemoveWorktreeRequest) -> Result<(), GitError> {
        let resolved_path =
            validate_worktree_path_async(req.worktree_root, req.worktree_path).await?;
        if let Some(branch) = &req.branch {
            validate_git_ref_name(branch)?;
        }

        let mut args = vec!["worktree".into(), "remove".into()];
        if req.force {
            args.push("--force".into());
        }
        args.push("--".into());
        args.push(resolved_path.to_string_lossy().into_owned());

        self.run_git_ok(&req.repo_dir, args).await?;
        self.run_git_ok(&req.repo_dir, vec!["worktree".into(), "prune".into()])
            .await?;

        if let Some(branch) = req.branch {
            let delete_flag = if req.force { "-D" } else { "-d" };
            self.run_git_ok(
                &req.repo_dir,
                vec!["branch".into(), delete_flag.into(), "--".into(), branch],
            )
            .await?;
        }

        Ok(())
    }

    /// Perform a zero-dirty-tree merge preflight using `git merge-tree --write-tree`.
    /// Never modifies the repository's working tree or index.
    pub async fn check_merge_tree(
        &self,
        repo_dir: &Path,
        base_ref: &str,
        branch_ref: &str,
    ) -> Result<MergeCheckOutcome, GitError> {
        validate_commit_ish(base_ref)?;
        validate_commit_ish(branch_ref)?;

        let args = vec![
            "merge-tree".into(),
            "--write-tree".into(),
            "--name-only".into(),
            "--no-messages".into(),
            "-z".into(),
            base_ref.to_owned(),
            branch_ref.to_owned(),
        ];

        let out = self.run_git(repo_dir, args.clone()).await?;
        match out.exit_code {
            0 => {
                let tree_oid = out
                    .stdout
                    .split('\0')
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_owned();
                if tree_oid.is_empty() {
                    return Err(GitError::UnexpectedOutput {
                        reason: "git merge-tree exited 0 without emitting a tree OID".to_owned(),
                    });
                }
                Ok(MergeCheckOutcome::Clean { tree_oid })
            }
            1 => {
                let mut parts = out.stdout.split('\0');
                let tree_oid = parts
                    .next()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned);
                let mut conflicting_files = Vec::new();
                for token in parts {
                    if token.is_empty() {
                        break;
                    }
                    conflicting_files.push(token.to_owned());
                }
                Ok(MergeCheckOutcome::Conflicted {
                    tree_oid,
                    conflicting_files,
                })
            }
            code => Err(GitError::CommandFailed {
                command: format!("git {}", args.join(" ")),
                exit_code: code,
                stderr: out.stderr.trim().to_owned(),
            }),
        }
    }

    async fn run_git(&self, cwd: &Path, args: Vec<String>) -> Result<GitCommandOutput, GitError> {
        self.runner
            .run(GitCommandSpec {
                program: "git".to_owned(),
                args,
                cwd: cwd.to_path_buf(),
                env: self.extra_env.clone(),
                timeout: self.timeout,
            })
            .await
    }

    async fn run_git_ok(
        &self,
        cwd: &Path,
        args: Vec<String>,
    ) -> Result<GitCommandOutput, GitError> {
        let display = format!("git {}", args.join(" "));
        let out = self.run_git(cwd, args).await?;
        if out.exit_code != 0 {
            return Err(GitError::CommandFailed {
                command: display,
                exit_code: out.exit_code,
                stderr: out.stderr.trim().to_owned(),
            });
        }
        Ok(out)
    }
}

async fn validate_worktree_path_async(root: PathBuf, target: PathBuf) -> Result<PathBuf, GitError> {
    tokio::task::spawn_blocking(move || validate_worktree_path(&root, &target))
        .await
        .map_err(|err| {
            GitError::Io(std::io::Error::other(format!(
                "worktree path validation task failed: {err}"
            )))
        })?
}

fn parse_porcelain_z_paths(raw: &str) -> Vec<String> {
    let mut files = Vec::new();
    let mut entries = raw.split('\0');
    while let Some(entry) = entries.next() {
        if entry.len() < 4 {
            continue;
        }
        let status_bytes = entry.as_bytes();
        let is_rename_or_copy =
            matches!(status_bytes[0], b'R' | b'C') || matches!(status_bytes[1], b'R' | b'C');
        let path = &entry[3..];
        if !path.is_empty() {
            files.push(path.to_owned());
        }
        if is_rename_or_copy {
            // Porcelain v1 `-z` emits the original path as the immediately following NUL token.
            let _ = entries.next();
        }
    }
    files
}

fn parse_left_right_counts(raw: &str) -> Result<(u32, u32), GitError> {
    let mut parts = raw.split_whitespace();
    let behind_str = parts.next().ok_or_else(|| GitError::UnexpectedOutput {
        reason: format!("missing behind count in rev-list output: {raw:?}"),
    })?;
    let ahead_str = parts.next().ok_or_else(|| GitError::UnexpectedOutput {
        reason: format!("missing ahead count in rev-list output: {raw:?}"),
    })?;
    let behind = behind_str
        .parse::<u32>()
        .map_err(|_| GitError::UnexpectedOutput {
            reason: format!("invalid behind count in rev-list output: {raw:?}"),
        })?;
    let ahead = ahead_str
        .parse::<u32>()
        .map_err(|_| GitError::UnexpectedOutput {
            reason: format!("invalid ahead count in rev-list output: {raw:?}"),
        })?;
    Ok((behind, ahead))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use crate::git::validation::{
        validate_commit_ish, validate_git_ref_name, validate_worktree_path,
    };

    #[test]
    fn rejects_option_injection_and_path_traversal() {
        let bad_refs = [
            "",
            "-b",
            "--upload-pack=evil",
            "feat..evil",
            "feat@{0}",
            "feat/a.lock",
            "bad\0ref",
            "bad\nref",
        ];
        for r in bad_refs {
            assert!(
                validate_git_ref_name(r).is_err(),
                "expected ref rejection for {r:?}"
            );
        }
        assert!(validate_git_ref_name("feat/worktree-1").is_ok());
        assert!(validate_commit_ish("HEAD").is_ok());
        assert!(validate_commit_ish("--all").is_err());

        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("worktrees");
        std::fs::create_dir_all(&root).unwrap();
        assert!(validate_worktree_path(&root, &root.join("../escape")).is_err());
        assert!(validate_worktree_path(&root, &root).is_err());
        assert!(validate_worktree_path(&root, &root.join("-dash")).is_err());
        assert!(validate_worktree_path(&root, &root.join("wt-1")).is_ok());
    }

    #[tokio::test]
    async fn worktree_lifecycle_and_zero_dirty_tree_merge_check() {
        let temp = tempfile::tempdir().unwrap();
        let repo = temp.path().join("repo");
        let wt_root = temp.path().join("worktrees");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&wt_root).unwrap();

        let run_git = |dir: &Path, args: &[&str]| {
            let out = std::process::Command::new("git")
                .args(args)
                .current_dir(dir)
                .env("GIT_AUTHOR_NAME", "Test")
                .env("GIT_AUTHOR_EMAIL", "test@maltor.local")
                .env("GIT_COMMITTER_NAME", "Test")
                .env("GIT_COMMITTER_EMAIL", "test@maltor.local")
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "git {:?} failed: {}",
                args,
                String::from_utf8_lossy(&out.stderr)
            );
            String::from_utf8_lossy(&out.stdout).trim().to_owned()
        };

        run_git(&repo, &["init", "-b", "main"]);
        std::fs::write(repo.join("shared.txt"), "line1\n").unwrap();
        run_git(&repo, &["add", "shared.txt"]);
        run_git(&repo, &["commit", "-m", "initial"]);
        let base_sha = run_git(&repo, &["rev-parse", "HEAD"]);

        let adapter = GitAdapter::with_default_runner();
        let wt_path = wt_root.join("agent-a");
        let created = adapter
            .create_worktree(CreateWorktreeRequest {
                repo_dir: repo.clone(),
                worktree_root: wt_root.clone(),
                worktree_path: wt_path.clone(),
                branch: "agent/a".to_owned(),
                base_commit: base_sha.clone(),
            })
            .await
            .expect("worktree created");

        assert_eq!(created.base_commit, base_sha);
        assert_eq!(created.head_commit, base_sha);

        // Dirty file detection
        std::fs::write(wt_path.join("new.txt"), "hello\n").unwrap();
        let dirty_status = adapter
            .worktree_status(&wt_path, Some(&base_sha))
            .await
            .unwrap();
        assert!(!dirty_status.is_clean);
        assert!(dirty_status.dirty_files.iter().any(|f| f == "new.txt"));
        assert!(!dirty_status.base_drifted);

        // Commit on agent/a and verify clean merge-tree + base drift
        run_git(&wt_path, &["add", "new.txt"]);
        run_git(&wt_path, &["commit", "-m", "add new.txt"]);

        let drifted_status = adapter
            .worktree_status(&wt_path, Some(&base_sha))
            .await
            .unwrap();
        assert!(drifted_status.is_clean);
        assert_eq!(drifted_status.commits_ahead_of_base, 1);
        assert!(drifted_status.base_drifted);

        let clean = adapter
            .check_merge_tree(&repo, "main", "agent/a")
            .await
            .unwrap();
        assert!(matches!(clean, MergeCheckOutcome::Clean { ref tree_oid } if !tree_oid.is_empty()));

        // Create conflicting change on main and agent/a without dirtying repo
        std::fs::write(repo.join("shared.txt"), "main-edit\n").unwrap();
        run_git(&repo, &["add", "shared.txt"]);
        run_git(&repo, &["commit", "-m", "main edit"]);

        std::fs::write(wt_path.join("shared.txt"), "branch-edit\n").unwrap();
        run_git(&wt_path, &["add", "shared.txt"]);
        run_git(&wt_path, &["commit", "-m", "branch edit"]);

        let conflicted = adapter
            .check_merge_tree(&repo, "main", "agent/a")
            .await
            .unwrap();
        match conflicted {
            MergeCheckOutcome::Conflicted {
                conflicting_files, ..
            } => {
                assert!(conflicting_files.iter().any(|f| f == "shared.txt"));
            }
            other => panic!("expected Conflicted, got {other:?}"),
        }

        // Parent repo working tree must remain completely clean!
        let parent_status = adapter.worktree_status(&repo, None).await.unwrap();
        assert!(parent_status.is_clean);

        // Remove worktree cleans filesystem & metadata
        adapter
            .remove_worktree(RemoveWorktreeRequest {
                repo_dir: repo.clone(),
                worktree_root: wt_root.clone(),
                worktree_path: wt_path.clone(),
                branch: Some("agent/a".to_owned()),
                force: true,
            })
            .await
            .unwrap();
        assert!(!wt_path.exists());
    }
}
