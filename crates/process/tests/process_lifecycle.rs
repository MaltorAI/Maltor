#![allow(clippy::expect_used, clippy::unwrap_used)]

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

#[cfg(unix)]
use maltor_process::is_process_group_alive;
use maltor_process::{
    ManagedSpawnSpec, OrphanSweepOutcome, ProcessError, ProcessIncarnation, ProcessRegistry,
    ProcessSpawner, StdioConfig, create_process_spawner, is_process_alive, probe_process_identity,
    sweep_orphan,
};
use tempfile::TempDir;
use tokio::time::sleep;

async fn wait_for_pid_file(path: &Path, timeout: Duration) -> u32 {
    let deadline = Instant::now() + timeout;
    loop {
        if let Ok(content) = fs::read_to_string(path)
            && let Ok(pid) = content.trim().parse::<u32>()
        {
            return pid;
        }
        assert!(
            Instant::now() < deadline,
            "timed out waiting for PID file {}",
            path.display()
        );
        sleep(Duration::from_millis(20)).await;
    }
}

async fn wait_until_dead(pid: u32, timeout: Duration) {
    let deadline = Instant::now() + timeout;
    loop {
        if !is_process_alive(pid) {
            return;
        }
        assert!(
            Instant::now() < deadline,
            "timed out waiting for pid {pid} to die"
        );
        sleep(Duration::from_millis(20)).await;
    }
}

#[cfg(unix)]
async fn spawn_grandchild_leader(
    spawner: &impl ProcessSpawner,
    pid_file: &Path,
    ignore_term: bool,
    exit_immediately: bool,
) -> (maltor_process::ManagedChild, u32) {
    let trap = if ignore_term { "trap \"\" TERM; " } else { "" };
    let tail = if exit_immediately {
        "while [ ! -f \"$CHILD_PID_FILE\" ]; do /bin/sleep 0.02; done\nexit 0"
    } else {
        "exec /bin/sleep 30"
    };
    let script = format!(
        "/bin/sh -c '{trap}echo $$ > \"$CHILD_PID_FILE.tmp\" && mv \"$CHILD_PID_FILE.tmp\" \"$CHILD_PID_FILE\"; exec /bin/sleep 30' </dev/null >/dev/null 2>&1 &\n{tail}"
    );
    let leader = spawner
        .spawn(
            ManagedSpawnSpec::new("/bin/sh", ["-c", &script])
                .with_stdio(StdioConfig::null())
                .with_env("CHILD_PID_FILE", pid_file.to_string_lossy().into_owned()),
        )
        .expect("spawn leader with grandchild");
    let child_pid = wait_for_pid_file(pid_file, Duration::from_secs(5)).await;
    (leader, child_pid)
}

#[tokio::test]
async fn rejects_malformed_and_hostile_spawn_inputs_fail_closed() {
    let registry = ProcessRegistry::new();

    type SpawnErrorCase = (&'static str, ManagedSpawnSpec, fn(&ProcessError) -> bool);
    let cases: Vec<SpawnErrorCase> = vec![
        (
            "empty_command",
            ManagedSpawnSpec::new("", Vec::<&str>::new()),
            |e| matches!(e, ProcessError::InvalidCommand { .. }),
        ),
        (
            "whitespace_command",
            ManagedSpawnSpec::new("   ", Vec::<&str>::new()),
            |e| matches!(e, ProcessError::InvalidCommand { .. }),
        ),
        (
            "nul_in_command",
            ManagedSpawnSpec::new("/bin/sh\0evil", Vec::<&str>::new()),
            |e| matches!(e, ProcessError::InvalidCommand { .. }),
        ),
        (
            "nul_in_arg",
            ManagedSpawnSpec::new("/bin/sh", ["-c", "echo\0hi"]),
            |e| matches!(e, ProcessError::InvalidArgument { .. }),
        ),
        (
            "nul_in_env_key",
            ManagedSpawnSpec::new("/bin/sh", ["-c", "true"]).with_env("BAD\0KEY", "1"),
            |e| matches!(e, ProcessError::InvalidEnv { .. }),
        ),
        (
            "nul_in_env_value",
            ManagedSpawnSpec::new("/bin/sh", ["-c", "true"]).with_env("GOOD_KEY", "bad\0val"),
            |e| matches!(e, ProcessError::InvalidEnv { .. }),
        ),
        (
            "nul_in_cwd",
            ManagedSpawnSpec::new("/bin/sh", ["-c", "true"]).with_cwd(PathBuf::from("/tmp/bad\0")),
            |e| matches!(e, ProcessError::InvalidWorkingDir { .. }),
        ),
        (
            "nonexistent_binary",
            ManagedSpawnSpec::new("/nonexistent/maltor-missing-binary-xyz", Vec::<&str>::new()),
            |e| matches!(e, ProcessError::SpawnFailed { .. }),
        ),
    ];

    for (name, spec, is_expected) in cases {
        let err = registry
            .spawn(spec)
            .expect_err("malformed or missing spawn input must fail");
        assert!(is_expected(&err), "case `{name}` got {err:?}");
    }

    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn spawns_via_injectable_spawner_and_reaps_with_100ms_grace() {
    let registry = ProcessRegistry::new();
    let spawner = create_process_spawner(&registry);

    let child = spawner
        .spawn(ManagedSpawnSpec::new("/bin/sleep", ["30"]).with_stdio(StdioConfig::null()))
        .expect("spawn sleep");
    let pid = child.pid();

    assert_eq!(registry.active_count(), 1);
    assert!(is_process_alive(pid));

    spawner
        .kill(&child, Some(Duration::from_millis(100)))
        .await
        .expect("kill child");

    wait_until_dead(pid, Duration::from_secs(3)).await;
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn injects_non_interactive_environment_defaults_into_spawned_child() {
    let registry = ProcessRegistry::new();
    let script = concat!(
        "printf '%s|%s|%s|%s|%s|%s' ",
        "\"$GIT_TERMINAL_PROMPT\" ",
        "\"$GIT_ASKPASS\" ",
        "\"$SSH_ASKPASS\" ",
        "\"$GCM_INTERACTIVE\" ",
        "\"$PAGER\" ",
        "\"$EDITOR\""
    );

    let child = registry
        .spawn(ManagedSpawnSpec::new("/bin/sh", ["-c", script]))
        .expect("spawn env check");
    let output = child
        .wait_with_bounded_output(Duration::from_millis(250))
        .await
        .expect("wait output");

    assert!(output.status.success());
    assert!(!output.output_truncated);
    assert_eq!(
        String::from_utf8_lossy(&output.stdout),
        "0|||never|cat|true"
    );
    registry
        .reap_all(Some(Duration::from_millis(200)))
        .await
        .expect("reap_all");
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn kills_managed_leader_and_spawned_grandchild_together() {
    let tmp = TempDir::new().expect("tempdir");
    let registry = ProcessRegistry::new();
    let spawner = create_process_spawner(&registry);
    let (leader, grandchild_pid) =
        spawn_grandchild_leader(&spawner, &tmp.path().join("grandchild.pid"), false, false).await;
    let leader_pid = leader.pid();

    assert!(is_process_alive(leader_pid));
    assert!(is_process_alive(grandchild_pid));

    spawner.kill(&leader, None).await.expect("kill tree");

    wait_until_dead(leader_pid, Duration::from_secs(5)).await;
    wait_until_dead(grandchild_pid, Duration::from_secs(5)).await;
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn escalates_to_sigkill_for_sigterm_ignoring_grandchild_within_200ms_grace() {
    let tmp = TempDir::new().expect("tempdir");
    let registry = ProcessRegistry::new();
    let (leader, grandchild_pid) = spawn_grandchild_leader(
        &registry,
        &tmp.path().join("sigterm-grandchild.pid"),
        true,
        false,
    )
    .await;
    let leader_pid = leader.pid();

    assert!(is_process_alive(leader_pid));
    assert!(is_process_alive(grandchild_pid));

    let started = Instant::now();
    registry
        .kill(&leader, Some(Duration::from_millis(200)))
        .await
        .expect("kill with sigkill escalation");
    let elapsed = started.elapsed();

    wait_until_dead(leader_pid, Duration::from_secs(3)).await;
    wait_until_dead(grandchild_pid, Duration::from_secs(3)).await;
    assert!(
        elapsed < Duration::from_secs(2),
        "SIGKILL escalation took too long: {elapsed:?}"
    );
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn reaps_orphan_sigterm_ignoring_grandchild_after_leader_exits_via_reap_all_and_sweep_orphan()
{
    // Part A: `ProcessRegistry::reap_all` reaps surviving orphan PGID after leader exits 0.
    {
        let tmp = TempDir::new().expect("tempdir");
        let registry = ProcessRegistry::new();
        let (leader, orphan_pid) = spawn_grandchild_leader(
            &registry,
            &tmp.path().join("orphan-reap-all.pid"),
            true,
            true,
        )
        .await;

        assert_eq!(
            leader.wait().await.expect("leader exits cleanly").code(),
            Some(0)
        );
        assert!(is_process_alive(orphan_pid));
        assert!(is_process_group_alive(leader.pgid().expect("unix pgid")));

        registry
            .reap_all(Some(Duration::from_millis(200)))
            .await
            .expect("reap_all orphans");

        wait_until_dead(orphan_pid, Duration::from_secs(3)).await;
        assert_eq!(registry.active_count(), 0);
        assert_eq!(registry.tracked_pgid_count(), 0);
    }

    // Part B: `sweep_orphan` reaps surviving orphan PGID across a simulated daemon restart.
    {
        let tmp = TempDir::new().expect("tempdir");
        let registry = ProcessRegistry::new();
        let (leader, orphan_pid) =
            spawn_grandchild_leader(&registry, &tmp.path().join("orphan-sweep.pid"), true, true)
                .await;
        let persisted_incarnation = leader.incarnation().clone();

        assert_eq!(
            leader.wait().await.expect("leader exits cleanly").code(),
            Some(0)
        );
        assert!(is_process_alive(orphan_pid));

        // Simulate daemon restart: drop the original registry and sweep only from persisted incarnation.
        drop(registry);

        let first = sweep_orphan(&persisted_incarnation, Duration::from_millis(200))
            .await
            .expect("sweep_orphan reaps surviving orphan pgid");
        assert_eq!(first, OrphanSweepOutcome::Reaped);

        wait_until_dead(orphan_pid, Duration::from_secs(3)).await;

        let second = sweep_orphan(&persisted_incarnation, Duration::from_millis(200))
            .await
            .expect("second sweep_orphan sees already dead");
        assert_eq!(second, OrphanSweepOutcome::AlreadyDead);
    }
}

#[cfg(unix)]
#[tokio::test]
async fn sweep_orphan_refuses_to_signal_benign_live_child_on_identity_mismatch() {
    let registry = ProcessRegistry::new();
    let benign = registry
        .spawn(ManagedSpawnSpec::new("/bin/sleep", ["30"]).with_stdio(StdioConfig::null()))
        .expect("spawn benign sleep");
    let pid = benign.pid();
    let observed = probe_process_identity(pid)
        .expect("probe benign child")
        .expect("benign child alive");

    let forged_cases = [
        ProcessIncarnation {
            pid,
            pgid: benign.pgid(),
            executable: PathBuf::from("/bin/echo"),
            started_at_unix_ms: observed.started_at_unix_ms,
            spawn_token: "forged-exe".to_string(),
        },
        ProcessIncarnation {
            pid,
            pgid: benign.pgid(),
            executable: observed.executable.clone(),
            started_at_unix_ms: observed.started_at_unix_ms.saturating_sub(30_000),
            spawn_token: "forged-time".to_string(),
        },
    ];

    for forged in &forged_cases {
        let outcome = sweep_orphan(forged, Duration::from_millis(100))
            .await
            .expect("mismatch must not error");
        assert!(
            matches!(outcome, OrphanSweepOutcome::IdentityMismatch { .. }),
            "expected IdentityMismatch, got {outcome:?}"
        );
        assert!(
            is_process_alive(pid),
            "benign live child must stay alive when identity mismatches"
        );
    }

    // Verified incarnation DOES reap the live child.
    let reaped = sweep_orphan(benign.incarnation(), Duration::from_millis(100))
        .await
        .expect("verified sweep succeeds");
    assert_eq!(reaped, OrphanSweepOutcome::Reaped);

    wait_until_dead(pid, Duration::from_secs(3)).await;
    registry
        .reap_all(Some(Duration::from_millis(100)))
        .await
        .expect("cleanup registry");
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn bounded_post_exit_pipe_drain_caps_lingering_grandchild_pipes_without_hanging() {
    let tmp = TempDir::new().expect("tempdir");
    let grandchild_pid_file = tmp.path().join("pipe-holder.pid");
    let registry = ProcessRegistry::new();

    // Grandchild inherits stdout and stderr without closing them and sleeps 30s; leader exits immediately.
    let script = r#"
        echo "leader-stdout-line"
        echo "leader-stderr-line" >&2
        /bin/sleep 30 &
        echo $! > "$GRANDCHILD_PID_FILE.tmp" && mv "$GRANDCHILD_PID_FILE.tmp" "$GRANDCHILD_PID_FILE"
        exit 0
    "#;

    let child = registry
        .spawn(ManagedSpawnSpec::new("/bin/sh", ["-c", script]).with_env(
            "GRANDCHILD_PID_FILE",
            grandchild_pid_file.to_string_lossy().into_owned(),
        ))
        .expect("spawn pipe-holder leader");

    // Request an oversized 10s timeout; implementation must clamp to 500ms max.
    let started = Instant::now();
    let output = child
        .wait_with_bounded_output(Duration::from_secs(10))
        .await
        .expect("bounded drain must return cleanly");
    let elapsed = started.elapsed();

    assert_eq!(output.status.code(), Some(0));
    assert!(
        output.output_truncated,
        "output_truncated must be true when descendant holds stdout/stderr open"
    );
    assert!(
        String::from_utf8_lossy(&output.stdout).contains("leader-stdout-line"),
        "stdout missing leader output: {:?}",
        String::from_utf8_lossy(&output.stdout)
    );
    assert!(
        String::from_utf8_lossy(&output.stderr).contains("leader-stderr-line"),
        "stderr missing leader output: {:?}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(
        elapsed >= Duration::from_millis(400) && elapsed < Duration::from_secs(2),
        "drain timeout was not clamped to ~500ms: {elapsed:?}"
    );

    let grandchild_pid = wait_for_pid_file(&grandchild_pid_file, Duration::from_secs(2)).await;
    registry
        .reap_all(Some(Duration::from_millis(200)))
        .await
        .expect("reap pipe-holder grandchild");
    wait_until_dead(grandchild_pid, Duration::from_secs(3)).await;
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn concurrent_kill_and_reap_all_settle_cleanly_without_deadlock_or_double_kill_errors() {
    let registry = ProcessRegistry::new();
    let child = registry
        .spawn(ManagedSpawnSpec::new("/bin/sleep", ["30"]).with_stdio(StdioConfig::null()))
        .expect("spawn child");
    let pid = child.pid();

    let (kill_a, kill_b, reap_a, reap_b) = tokio::join!(
        registry.kill(&child, Some(Duration::from_millis(150))),
        registry.kill(&child, Some(Duration::from_millis(150))),
        registry.reap_all(Some(Duration::from_millis(150))),
        registry.reap_all(Some(Duration::from_millis(150))),
    );

    kill_a.expect("first concurrent kill succeeds");
    kill_b.expect("second concurrent kill succeeds");
    reap_a.expect("first concurrent reap_all succeeds");
    reap_b.expect("second concurrent reap_all succeeds");

    wait_until_dead(pid, Duration::from_secs(3)).await;
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn untracked_kill_by_pid_and_already_reaped_kill_are_safe_no_ops() {
    let registry = ProcessRegistry::new();

    // Spawn a benign process completely outside `ProcessRegistry` in its own process group
    // (matching any real external daemon/agent/shell that leads its own PGID).
    use std::os::unix::process::CommandExt;
    let mut benign = std::process::Command::new("/bin/sleep")
        .arg("30")
        .process_group(0)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .expect("spawn external benign sleep");
    let benign_pid = benign.id();
    assert!(is_process_alive(benign_pid));

    // Spawn and naturally reap a managed child so it is removed from `active` and `posix_pgids`.
    let short_lived = registry
        .spawn(ManagedSpawnSpec::new("/bin/sh", ["-c", "exit 0"]).with_stdio(StdioConfig::null()))
        .expect("spawn short-lived child");
    let status = short_lived.wait().await.expect("short-lived exits");
    assert!(status.success());
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);

    // Calling `kill` on the already-reaped handle and `kill_by_pid` on an untracked PID
    // must both be safe no-ops without signaling any process.
    registry
        .kill(&short_lived, Some(Duration::from_millis(100)))
        .await
        .expect("killing already-reaped child must be a no-op");
    registry
        .kill_by_pid(benign_pid, Some(Duration::from_millis(100)))
        .await
        .expect("killing untracked pid must be a no-op");

    sleep(Duration::from_millis(100)).await;
    assert!(
        benign.try_wait().expect("try_wait benign").is_none(),
        "untracked benign process must remain running after kill_by_pid"
    );

    let _ = benign.kill();
    let _ = benign.wait();
}

#[cfg(unix)]
#[tokio::test]
async fn sweep_orphan_refuses_pre_boot_or_newer_than_member_dead_leader_pgid() {
    let tmp = TempDir::new().expect("tempdir");
    let registry = ProcessRegistry::new();
    let (leader, orphan_pid) = spawn_grandchild_leader(
        &registry,
        &tmp.path().join("orphan-boot-check.pid"),
        false,
        true,
    )
    .await;
    let real_incarnation = leader.incarnation().clone();
    assert!(leader.wait().await.expect("leader exit").success());
    assert!(is_process_alive(orphan_pid));

    // Pre-boot incarnation (`started_at_unix_ms = 1_000`) cannot belong to a live PGID after reboot.
    let mut pre_boot = real_incarnation.clone();
    pre_boot.started_at_unix_ms = 1_000;
    let pre_boot_outcome = sweep_orphan(&pre_boot, Duration::from_millis(100))
        .await
        .expect("pre-boot sweep must not error");
    assert_eq!(
        pre_boot_outcome,
        OrphanSweepOutcome::AlreadyDead,
        "pre-boot dead-leader sweep must return AlreadyDead without signaling"
    );
    sleep(Duration::from_millis(80)).await;
    assert!(
        is_process_alive(orphan_pid),
        "live orphan group must remain untouched on pre-boot started_at_unix_ms"
    );

    // Same-boot incarnation strictly newer than the live group member must be rejected.
    let mut newer_than_member = real_incarnation.clone();
    newer_than_member.started_at_unix_ms =
        real_incarnation.started_at_unix_ms.saturating_add(60_000);
    let newer_outcome = sweep_orphan(&newer_than_member, Duration::from_millis(100))
        .await
        .expect("member start-time mismatch must not error");
    assert!(
        matches!(newer_outcome, OrphanSweepOutcome::IdentityMismatch { .. }),
        "dead-leader sweep newer than live group member must return IdentityMismatch, got {newer_outcome:?}"
    );
    sleep(Duration::from_millis(80)).await;
    assert!(
        is_process_alive(orphan_pid),
        "live orphan group must remain untouched when a member started before incarnation"
    );

    registry
        .reap_all(Some(Duration::from_millis(150)))
        .await
        .expect("cleanup orphan group");
    wait_until_dead(orphan_pid, Duration::from_secs(3)).await;
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn sweep_orphan_kills_only_leader_when_live_leader_pgid_mismatches() {
    let registry = ProcessRegistry::new();
    let leader = registry
        .spawn(ManagedSpawnSpec::new("/bin/sleep", ["30"]).with_stdio(StdioConfig::null()))
        .expect("spawn leader");
    let sibling = registry
        .spawn(ManagedSpawnSpec::new("/bin/sleep", ["30"]).with_stdio(StdioConfig::null()))
        .expect("spawn sibling");

    let leader_pid = leader.pid();
    let sibling_pid = sibling.pid();
    assert_ne!(leader.pgid(), sibling.pgid());

    // Forge an incarnation matching `leader`'s identity but pointing `pgid` at `sibling`'s group.
    let mut mismatched_pgid = leader.incarnation().clone();
    mismatched_pgid.pgid = sibling.pgid();

    let outcome = sweep_orphan(&mismatched_pgid, Duration::from_millis(150))
        .await
        .expect("mismatched pgid sweep must reap only the verified leader");
    assert_eq!(outcome, OrphanSweepOutcome::Reaped);

    wait_until_dead(leader_pid, Duration::from_secs(3)).await;
    sleep(Duration::from_millis(80)).await;
    assert!(
        is_process_alive(sibling_pid),
        "sibling process in unrelated pgid must remain alive when leader pgid mismatches"
    );

    registry
        .reap_all(Some(Duration::from_millis(150)))
        .await
        .expect("cleanup sibling");
    wait_until_dead(sibling_pid, Duration::from_secs(3)).await;
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(windows)]
#[tokio::test]
async fn windows_job_object_kills_managed_leader_and_spawned_grandchild_together() {
    let tmp = TempDir::new().expect("tempdir");
    let pid_file = tmp.path().join("win-grandchild.pid");
    let registry = ProcessRegistry::new();
    let spawner = create_process_spawner(&registry);

    // Spawn a PowerShell leader that launches a child `ping.exe` inside the inherited Job Object,
    // writes the grandchild PID atomically, and blocks until terminated.
    let ps_script = concat!(
        "$p = Start-Process -FilePath 'ping.exe' -ArgumentList '-n','30','127.0.0.1' -PassThru -WindowStyle Hidden; ",
        "Set-Content -LiteralPath ($env:CHILD_PID_FILE + '.tmp') -Value $p.Id -NoNewline; ",
        "Move-Item -LiteralPath ($env:CHILD_PID_FILE + '.tmp') -Destination $env:CHILD_PID_FILE -Force; ",
        "Start-Sleep -Seconds 30"
    );
    let leader = spawner
        .spawn(
            ManagedSpawnSpec::new(
                "powershell.exe",
                [
                    "-NoLogo",
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    ps_script,
                ],
            )
            .with_stdio(StdioConfig::null())
            .with_env("CHILD_PID_FILE", pid_file.to_string_lossy().into_owned()),
        )
        .expect("spawn powershell leader");
    let leader_pid = leader.pid();
    let grandchild_pid = wait_for_pid_file(&pid_file, Duration::from_secs(10)).await;

    assert!(is_process_alive(leader_pid));
    assert!(is_process_alive(grandchild_pid));

    spawner
        .kill(&leader, Some(Duration::from_millis(200)))
        .await
        .expect("terminate Win32 Job Object");

    wait_until_dead(leader_pid, Duration::from_secs(5)).await;
    wait_until_dead(grandchild_pid, Duration::from_secs(5)).await;
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}

#[cfg(windows)]
#[tokio::test]
async fn windows_incarnation_sweep_env_and_untracked_no_op_guards() {
    let registry = ProcessRegistry::new();

    // 1. Non-interactive env injection + bounded output drain on Windows.
    let env_child = registry
        .spawn(ManagedSpawnSpec::new(
            "powershell.exe",
            [
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "[Console]::Out.Write(\"$env:GIT_TERMINAL_PROMPT|$env:GCM_INTERACTIVE|$env:PAGER|$env:EDITOR\")",
            ],
        ))
        .expect("spawn powershell env probe");
    let out = env_child
        .wait_with_bounded_output(Duration::from_millis(300))
        .await
        .expect("bounded output on Windows");
    assert!(out.status.success());
    assert_eq!(
        String::from_utf8_lossy(&out.stdout).trim(),
        "0|never|cat|true"
    );

    // 2. Identity mismatch refuses to terminate live process; verified incarnation reaps it.
    let sleeper = registry
        .spawn(
            ManagedSpawnSpec::new("ping.exe", ["-n", "30", "127.0.0.1"])
                .with_stdio(StdioConfig::null()),
        )
        .expect("spawn ping sleeper");
    let pid = sleeper.pid();
    let observed = probe_process_identity(pid)
        .expect("probe Windows process identity")
        .expect("sleeper must be alive");

    let forged = ProcessIncarnation {
        pid,
        pgid: None,
        executable: PathBuf::from(r"C:\Windows\System32\notepad.exe"),
        started_at_unix_ms: observed.started_at_unix_ms,
        spawn_token: "forged-win".to_string(),
    };
    let mismatch = sweep_orphan(&forged, Duration::from_millis(150))
        .await
        .expect("mismatch must not error");
    assert!(matches!(
        mismatch,
        OrphanSweepOutcome::IdentityMismatch { .. }
    ));
    assert!(is_process_alive(pid));

    // Untracked external process must not be killed by `kill_by_pid`.
    let mut external = std::process::Command::new("ping.exe")
        .args(["-n", "30", "127.0.0.1"])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .expect("spawn external ping");
    registry
        .kill_by_pid(external.id(), Some(Duration::from_millis(100)))
        .await
        .expect("untracked kill_by_pid must be a safe no-op");
    sleep(Duration::from_millis(80)).await;
    assert!(external.try_wait().expect("try_wait external").is_none());
    let _ = external.kill();
    let _ = external.wait();

    let reaped = sweep_orphan(sleeper.incarnation(), Duration::from_millis(200))
        .await
        .expect("verified Windows orphan sweep");
    assert_eq!(reaped, OrphanSweepOutcome::Reaped);
    wait_until_dead(pid, Duration::from_secs(5)).await;

    registry
        .reap_all(Some(Duration::from_millis(200)))
        .await
        .expect("cleanup Windows registry");
    assert_eq!(registry.active_count(), 0);
    assert_eq!(registry.tracked_pgid_count(), 0);
}
