#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

use maltor_contract::desktop::{
    DesktopBeforeQuitStatus, DesktopHexColor, DesktopOpenTarget, DesktopThemeSource,
};
use maltor_daemon_core::runtime::DaemonEnvMode;
use maltor_daemon_core::transport::host::{
    LocalDaemonAttachOptions, MaltordLaunchOptions, ManagedDaemonOwnership, start_maltord,
};
use maltor_desktop::commands::{BridgeInitConfig, build_bridge_init_script};
use maltor_desktop::daemon::DesktopDaemonManager;
use maltor_desktop::lifecycle::{CloseAction, QuitCoordinator, QuitDecision};
use maltor_desktop::menu::MENU_ID_CHECK_UPDATES;
use maltor_desktop::open_targets::{
    MAX_PENDING_OPEN_TARGETS, OPEN_TARGET_DEDUP_WINDOW, OpenTargetQueue,
    extract_file_path_targets_from_args, extract_open_targets_from_args,
};
use maltor_desktop::platform::{
    resolve_linux_dmabuf_policy, resolve_linux_dmabuf_policy_with_flags,
};
use maltor_desktop::prefs::{
    DEFAULT_DARK_BACKGROUND, DEFAULT_LIGHT_BACKGROUND, SHELL_PREFS_FILENAME, ShellPreferences,
};
use maltor_desktop::security::{
    MAX_URL_LENGTH, SecurityError, WebviewNavigationDecision, classify_webview_navigation,
    classify_webview_popup, parse_open_target, validate_deep_link_url, validate_external_url,
    validate_https_url,
};
use maltor_desktop::updater::{
    DEFAULT_UPDATER_ENDPOINTS, MAX_UPDATER_ENDPOINTS, MAX_UPDATER_URL_LENGTH, UpdaterConfigError,
    resolve_updater_endpoints,
};
use tokio::net::TcpListener;

#[test]
fn external_url_and_open_target_guards_reject_hostile_inputs_and_enforce_queue_cap() {
    for valid in [
        "https://maltorai.com/docs?tab=getting-started",
        "http://127.0.0.1:5173/settings",
        "  https://example.com/path#frag  ",
        "mailto:support@maltorai.com?subject=Help",
    ] {
        assert!(
            validate_external_url(valid).is_ok(),
            "expected valid external URL: {valid}"
        );
    }

    let oversized = format!("https://example.com/{}", "a".repeat(MAX_URL_LENGTH));
    for invalid in [
        "",
        "   ",
        "javascript:alert(1)",
        "file:///etc/passwd",
        "data:text/html,<script>alert(1)</script>",
        "vbscript:msgbox(1)",
        "ftp://example.com/file",
        "https://example.com/\r\nInjected: 1",
        "https://example.com/\0null",
        "https://example.com/\x1fctrl",
        "https://user:pass@example.com/secret",
        "https://user@example.com/secret",
        "http:///no-host",
        "mailto:not-an-email",
        "mailto:/etc/passwd",
        oversized.as_str(),
    ] {
        assert!(
            validate_external_url(invalid).is_err(),
            "expected hostile external URL rejection for: {invalid:?}"
        );
    }

    assert!(validate_deep_link_url("maltor://settings/appearance").is_ok());
    assert!(validate_deep_link_url("maltor:///workspace").is_ok());
    for invalid_deep_link in [
        "",
        "maltor://",
        "https://maltorai.com/settings",
        "javascript:alert(1)",
        "maltor://settings\r\n",
        "maltor://settings\0",
        &format!("maltor://settings/{}", "x".repeat(MAX_URL_LENGTH)),
    ] {
        assert!(
            validate_deep_link_url(invalid_deep_link).is_err(),
            "expected deep link rejection for: {invalid_deep_link:?}"
        );
    }

    let existing_dir = tempfile::tempdir().unwrap();
    let existing_file = existing_dir.path().join("README.md");
    std::fs::write(&existing_file, "# Maltor\n").unwrap();

    let parsed_url = parse_open_target("maltor://settings/hosts", None, |_| false);
    assert_eq!(
        parsed_url,
        Some(DesktopOpenTarget::Url {
            url: "maltor://settings/hosts".to_owned(),
        })
    );

    let parsed_path =
        parse_open_target(existing_file.to_str().unwrap(), None, |candidate: &Path| {
            candidate.exists()
        });
    assert!(matches!(parsed_path, Some(DesktopOpenTarget::Path { .. })));

    assert!(parse_open_target("file:///etc/passwd", None, |_| true).is_none());
    assert!(parse_open_target("javascript:alert(1)", None, |_| true).is_none());
    assert!(parse_open_target("/tmp/has\0null", None, |_| true).is_none());
    assert!(
        parse_open_target(
            &format!("/tmp/{}", "a".repeat(MAX_URL_LENGTH)),
            None,
            |_| { true }
        )
        .is_none()
    );

    let args = vec![
        "maltor-desktop".to_owned(),
        "--flag".to_owned(),
        "maltor://settings/appearance".to_owned(),
        "javascript:alert(1)".to_owned(),
        existing_file.to_string_lossy().into_owned(),
    ];
    let extracted = extract_open_targets_from_args(&args, None, |p| p.exists());
    assert_eq!(extracted.len(), 2);

    // Single-ingress file-path extractor must filter out maltor:// deep links.
    let file_only = extract_file_path_targets_from_args(&args, None, |p| p.exists());
    assert_eq!(
        file_only,
        vec![DesktopOpenTarget::Path {
            file_path: existing_file.to_string_lossy().into_owned(),
        }]
    );

    // 500ms deduplication window suppresses duplicate targets in both buffering and ready modes.
    let t0 = Instant::now();
    let dup_target = DesktopOpenTarget::Url {
        url: "maltor://settings/appearance".to_owned(),
    };
    let mut dedup_queue = OpenTargetQueue::new();
    assert!(dedup_queue.enqueue_at(dup_target.clone(), t0));
    assert!(!dedup_queue.enqueue_at(dup_target.clone(), t0 + Duration::from_millis(200)));
    assert_eq!(dedup_queue.pending_len(), 1);
    assert!(dedup_queue.enqueue_at(dup_target.clone(), t0 + OPEN_TARGET_DEDUP_WINDOW));
    assert_eq!(dedup_queue.pending_len(), 2);

    // Ready-mode duplicate suppression across consecutive ingress callbacks.
    let drained_dedup = dedup_queue.mark_renderer_ready();
    assert_eq!(drained_dedup.len(), 2);
    assert!(
        dedup_queue
            .enqueue_or_deliver_at(
                dup_target.clone(),
                t0 + OPEN_TARGET_DEDUP_WINDOW + Duration::from_millis(10)
            )
            .is_none()
    );
    assert_eq!(
        dedup_queue.enqueue_or_deliver_at(dup_target, t0 + OPEN_TARGET_DEDUP_WINDOW * 2),
        Some(DesktopOpenTarget::Url {
            url: "maltor://settings/appearance".to_owned(),
        })
    );

    // Queue cap eviction: pushing MAX_PENDING_OPEN_TARGETS + 5 keeps the newest 32 in FIFO order.
    let mut queue = OpenTargetQueue::new();
    for idx in 0..(MAX_PENDING_OPEN_TARGETS + 5) {
        let accepted = queue.enqueue(DesktopOpenTarget::Url {
            url: format!("maltor://workspace/{idx}"),
        });
        assert!(accepted);
    }
    assert_eq!(queue.pending_len(), MAX_PENDING_OPEN_TARGETS);

    // Reject hostile URL even if passed directly to queue.
    assert!(!queue.enqueue(DesktopOpenTarget::Url {
        url: "javascript:alert(1)".to_owned(),
    }));
    assert_eq!(queue.pending_len(), MAX_PENDING_OPEN_TARGETS);

    let drained = queue.mark_renderer_ready();
    assert_eq!(drained.len(), MAX_PENDING_OPEN_TARGETS);
    assert_eq!(
        drained.first(),
        Some(&DesktopOpenTarget::Url {
            url: "maltor://workspace/5".to_owned(),
        })
    );
    assert_eq!(
        drained.last(),
        Some(&DesktopOpenTarget::Url {
            url: format!("maltor://workspace/{}", MAX_PENDING_OPEN_TARGETS + 4),
        })
    );
    assert_eq!(queue.pending_len(), 0);
}

#[test]
fn shell_preferences_round_trip_atomic_0600_recovers_corrupt_json_and_clamps_zoom() {
    let dir = tempfile::tempdir().unwrap();
    let prefs_path = dir.path().join(SHELL_PREFS_FILENAME);

    let mut prefs = ShellPreferences {
        theme_source: DesktopThemeSource::Dark,
        background_color: Some(DesktopHexColor::new("#18181b").unwrap()),
        zoom_factor: 1.0,
    };
    assert_eq!(prefs.set_zoom_factor(f64::NAN), 1.0);
    assert_eq!(prefs.set_zoom_factor(f64::INFINITY), 1.0);
    assert_eq!(prefs.set_zoom_factor(0.1), 0.75);
    assert_eq!(prefs.set_zoom_factor(5.0), 1.75);
    assert_eq!(prefs.set_zoom_factor(1.256), 1.26);

    prefs.save(dir.path()).expect("atomic save must succeed");
    assert!(prefs_path.exists());

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&prefs_path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "shell-prefs.json must be written 0600");
    }

    let loaded = ShellPreferences::load(dir.path());
    assert_eq!(loaded, prefs);
    assert_eq!(loaded.resolve_background_color(true).as_str(), "#18181b");

    // Corrupt JSON must fall back cleanly to defaults.
    std::fs::write(&prefs_path, "{corrupt json").unwrap();
    let recovered = ShellPreferences::load(dir.path());
    assert_eq!(recovered, ShellPreferences::default());
    assert_eq!(
        recovered.resolve_background_color(false).as_str(),
        DEFAULT_LIGHT_BACKGROUND
    );
    assert_eq!(
        recovered.resolve_background_color(true).as_str(),
        DEFAULT_DARK_BACKGROUND
    );

    // Invalid hex color and out-of-range zoom in persisted JSON must fail closed / sanitize.
    std::fs::write(
        &prefs_path,
        r##"{"themeSource":"light","backgroundColor":"not-a-hex","zoomFactor":99.0}"##,
    )
    .unwrap();
    let sanitized = ShellPreferences::load(dir.path());
    assert_eq!(sanitized.theme_source, DesktopThemeSource::Light);
    assert_eq!(sanitized.background_color, None);
    assert_eq!(sanitized.zoom_factor, 1.75);
}

#[test]
fn linux_dmabuf_policy_matrix_respects_user_overrides_and_wayland_nvidia() {
    let matrix = [
        // (existing_webkit_disable, opt_in, disable_flag, session, nvidia, expected)
        (Some("0"), None, Some("1"), Some("wayland"), true, None),
        (Some("1"), None, None, Some("wayland"), true, None),
        (None, Some("1"), Some("1"), Some("wayland"), true, None),
        (None, Some("true"), None, Some("wayland"), true, None),
        (None, None, Some("1"), Some("x11"), false, Some("1")),
        (None, Some("0"), None, Some("x11"), false, Some("1")),
        (None, None, None, Some("wayland"), true, Some("1")),
        (None, None, None, Some("WAYLAND"), true, Some("1")),
        (None, None, None, Some("wayland"), false, None),
        (None, None, None, Some("x11"), true, None),
        (None, None, None, Some("x11"), false, None),
        (None, None, None, None, true, None),
    ];

    for (existing, opt_in, disable_flag, session, nvidia, expected) in matrix {
        let actual =
            resolve_linux_dmabuf_policy_with_flags(existing, opt_in, disable_flag, session, nvidia);
        assert_eq!(
            actual, expected,
            "matrix case failed: existing={existing:?} opt_in={opt_in:?} disable={disable_flag:?} session={session:?} nvidia={nvidia}"
        );
    }

    // Also verify the 4-argument helper directly.
    assert_eq!(
        resolve_linux_dmabuf_policy(None, None, Some("wayland"), true),
        Some("1")
    );
    assert_eq!(
        resolve_linux_dmabuf_policy(Some("0"), None, Some("wayland"), true),
        None
    );
    assert_eq!(
        resolve_linux_dmabuf_policy(None, Some("1"), Some("wayland"), true),
        None
    );
    assert_eq!(
        resolve_linux_dmabuf_policy(None, None, Some("x11"), true),
        None
    );
}

fn test_launch_options(data_dir: &Path, port: u16) -> MaltordLaunchOptions {
    MaltordLaunchOptions {
        mode: Some(DaemonEnvMode::Test),
        host: Some("127.0.0.1".to_owned()),
        port: Some(port),
        data_dir: Some(data_dir.to_path_buf()),
        ..Default::default()
    }
}

fn test_attach_options(
    data_dir: &Path,
    port: u16,
    probe_timeout: Duration,
) -> LocalDaemonAttachOptions {
    LocalDaemonAttachOptions {
        runtime_file_override: None,
        launch: test_launch_options(data_dir, port),
        probe_timeout,
        allow_ephemeral_port_fallback: true,
    }
}

#[test]
fn resolve_default_attach_options_leaves_dev_bind_unset_and_pins_packaged_bind() {
    let dev = DesktopDaemonManager::resolve_default_attach_options(false);
    assert_eq!(dev.launch.mode, Some(DaemonEnvMode::Development));
    assert_eq!(dev.launch.host, None);
    assert_eq!(dev.launch.port, None);

    let packaged = DesktopDaemonManager::resolve_default_attach_options(true);
    assert_eq!(packaged.launch.mode, Some(DaemonEnvMode::Production));
    assert_eq!(packaged.launch.host.as_deref(), Some("127.0.0.1"));
    assert_eq!(packaged.launch.port, Some(4310));
}

#[tokio::test]
async fn daemon_manager_attaches_external_falls_back_on_port_collision_and_cleans_up_embedded() {
    // 1. Attach to external maltord -> shutdown must NOT kill external daemon.
    let ext_dir = tempfile::tempdir().unwrap();
    let external = start_maltord(test_launch_options(ext_dir.path(), 0))
        .await
        .expect("start external maltord");

    let attached = DesktopDaemonManager::start_with_options(test_attach_options(
        ext_dir.path(),
        0,
        Duration::from_secs(2),
    ))
    .await
    .expect("attach to external daemon");

    assert_eq!(
        attached.ownership(),
        ManagedDaemonOwnership::AttachedExternal
    );
    assert_eq!(attached.credentials().token, external.token());
    attached
        .shutdown()
        .await
        .expect("attached shutdown is no-op");
    attached
        .shutdown()
        .await
        .expect("second attached shutdown is idempotent");
    assert!(
        external.runtime_json_path().exists(),
        "external daemon must remain alive after attached desktop shutdown"
    );
    assert!(external.stop().await.all_succeeded());

    // 2. Port collision fallback + clean embedded shutdown (removes runtime.json & lock).
    let occupier = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let occupied_port = occupier.local_addr().unwrap().port();
    let emb_dir = tempfile::tempdir().unwrap();

    let embedded = DesktopDaemonManager::start_with_options(test_attach_options(
        emb_dir.path(),
        occupied_port,
        Duration::from_millis(200),
    ))
    .await
    .expect("boot embedded daemon with ephemeral port fallback");

    assert_eq!(
        embedded.ownership(),
        ManagedDaemonOwnership::EmbeddedInProcess
    );
    assert!(
        !embedded
            .credentials()
            .base_url
            .ends_with(&format!(":{occupied_port}"))
    );
    assert!(emb_dir.path().join("runtime.json").exists());
    assert!(emb_dir.path().join("maltord.lock").exists());

    embedded.shutdown().await.expect("embedded shutdown");
    embedded
        .shutdown()
        .await
        .expect("embedded shutdown must be idempotent");
    assert!(!emb_dir.path().join("runtime.json").exists());
    assert!(!emb_dir.path().join("maltord.lock").exists());
    drop(occupier);
}

#[test]
fn quit_coordinator_and_bridge_surface_preserve_zero_business_ipc_contract() {
    // 1. Close-to-tray & blocking-work quit state machine.
    let mut qc = QuitCoordinator::new();
    assert_eq!(qc.on_window_close_requested(), CloseAction::HideToTray);
    assert!(!qc.is_quitting());

    qc.set_before_quit_status(DesktopBeforeQuitStatus {
        has_blocking_work: true,
        reason: Some("2 agent runs active".to_owned()),
    });
    assert_eq!(qc.on_window_close_requested(), CloseAction::HideToTray);

    let decision = qc.request_quit();
    assert_eq!(
        decision,
        QuitDecision::NeedsConfirmation(DesktopBeforeQuitStatus {
            has_blocking_work: true,
            reason: Some("2 agent runs active".to_owned()),
        })
    );
    assert!(!qc.is_quitting());

    qc.cancel_quit();
    assert_eq!(qc.on_window_close_requested(), CloseAction::HideToTray);

    assert!(matches!(
        qc.request_quit(),
        QuitDecision::NeedsConfirmation(_)
    ));
    assert!(qc.confirm_quit());
    assert!(qc.is_quitting());
    assert_eq!(qc.on_window_close_requested(), CloseAction::AllowClose);
    assert_eq!(qc.request_quit(), QuitDecision::AlreadyQuitting);

    // Non-blocking quit proceeds immediately.
    let mut fast_qc = QuitCoordinator::new();
    assert_eq!(fast_qc.request_quit(), QuitDecision::ProceedImmediate);
    assert!(fast_qc.is_quitting());
    assert_eq!(fast_qc.on_window_close_requested(), CloseAction::AllowClose);

    // 2. Execute rendered bridge init script in Node VM with mocked Tauri internals.
    let rendered_bridge = build_bridge_init_script(BridgeInitConfig {
        platform: "darwin",
        is_packaged: true,
        initial_zoom_factor: 5.0,
        titlebar_inset: "leading",
        draggable_titlebar: true,
        initial_fullscreen: false,
        initial_window_focused: true,
        menu_owns_workspace_shortcuts: true,
    });
    let rendered_fullscreen_bridge = build_bridge_init_script(BridgeInitConfig {
        platform: "darwin",
        is_packaged: false,
        initial_zoom_factor: 1.0,
        titlebar_inset: "leading",
        draggable_titlebar: true,
        initial_fullscreen: true,
        initial_window_focused: false,
        menu_owns_workspace_shortcuts: true,
    });
    let required_bridge_keys = [
        "platform",
        "isPackaged",
        "titlebarInset",
        "draggableTitlebar",
        "initialFullscreen",
        "initialWindowFocused",
        "menuOwnsWorkspaceShortcuts",
        "notifyReady",
        "getLocalDaemonCredentials",
        "pickDirectory",
        "openExternal",
        "setThemeSource",
        "getNativeThemeShouldUseDark",
        "onNativeThemeChange",
        "getFullscreenState",
        "onFullscreenChange",
        "isWindowFocused",
        "onWindowFocusChange",
        "onShellCommand",
        "onZoomChange",
        "onNotificationClick",
        "onOpenTarget",
        "showNotification",
        "setBadgeCount",
        "setProgressBar",
        "confirmDialog",
        "getLoginItemSettings",
        "setLoginItemSettings",
        "setDocumentState",
        "reportBeforeQuitStatus",
        "getZoomFactor",
        "setZoomFactor",
    ];
    let required_keys_json = serde_json::to_string(&required_bridge_keys).unwrap();
    let harness = format!(
        r#"
const assert = require("node:assert/strict");
const vm = require("node:vm");

const calls = [];
const callbacks = new Map();
const pendingListens = [];
let nextCallbackId = 1;
let nextEventId = 100;
let suppressNotification = false;

const notificationInstances = [];
function MockNotification(title, options) {{
  this.title = title;
  this.options = options;
  this.onclick = null;
  notificationInstances.push(this);
}}
MockNotification.permission = "default";

const windowObj = {{
  Notification: MockNotification,
  __TAURI_INTERNALS__: {{
    transformCallback(fn) {{
      const id = nextCallbackId++;
      callbacks.set(id, fn);
      return id;
    }},
    invoke(cmd, payload) {{
      calls.push({{ cmd, payload }});
      if (cmd === "plugin:event|listen") {{
        return new Promise((resolve, reject) => {{
          pendingListens.push({{ event: payload.event, handler: payload.handler, resolve, reject }});
        }});
      }}
      if (cmd === "shell_should_suppress_notification") {{
        return Promise.resolve(suppressNotification);
      }}
      return Promise.resolve(null);
    }},
  }},
}};

const context = vm.createContext({{
  window: windowObj,
  console,
  Promise,
  Math,
  Number,
  Object,
  Error,
  TypeError,
}});

vm.runInContext({script}, context);

const bridge = windowObj.__MALTOR_DESKTOP__;
assert.ok(bridge, "window.__MALTOR_DESKTOP__ must exist");
assert.equal(Object.isFrozen(bridge), true, "bridge must be frozen");
const descriptor = Object.getOwnPropertyDescriptor(windowObj, "__MALTOR_DESKTOP__");
assert.equal(descriptor.writable, false, "bridge property must be non-writable");
assert.equal(descriptor.configurable, false, "bridge property must be non-configurable");

const requiredKeys = {required_keys};
for (const key of requiredKeys) {{
  assert.equal(Object.prototype.hasOwnProperty.call(bridge, key), true, `missing bridge key: ${{key}}`);
}}
assert.equal(Object.keys(bridge).length, requiredKeys.length, "unexpected bridge key count");

// Frozen host capability snapshot + notifyReady IPC.
assert.equal(bridge.platform, "darwin");
assert.equal(bridge.isPackaged, true);
assert.equal(bridge.titlebarInset, "leading");
assert.equal(bridge.draggableTitlebar, true);
assert.equal(bridge.initialFullscreen, false);
assert.equal(bridge.initialWindowFocused, true);
assert.equal(bridge.menuOwnsWorkspaceShortcuts, true);
bridge.notifyReady();
assert.equal(calls.filter((c) => c.cmd === "shell_window_ready").length, 1);

// Document dataset stamping with DOM present (normal vs initial fullscreen).
const docNormal = {{ documentElement: {{ dataset: {{}} }} }};
const normalWin = {{ __TAURI_INTERNALS__: windowObj.__TAURI_INTERNALS__ }};
vm.runInContext({script}, vm.createContext({{ window: normalWin, document: docNormal, console, Promise, Math, Number, Object, Error, TypeError }}));
assert.equal(docNormal.documentElement.dataset.host, "desktop");
assert.equal(docNormal.documentElement.dataset.titlebarInset, "leading");

const docFs = {{ documentElement: {{ dataset: {{}} }} }};
const fsWin = {{ __TAURI_INTERNALS__: windowObj.__TAURI_INTERNALS__ }};
vm.runInContext({fs_script}, vm.createContext({{ window: fsWin, document: docFs, console, Promise, Math, Number, Object, Error, TypeError }}));
assert.equal(docFs.documentElement.dataset.host, "desktop");
assert.equal(docFs.documentElement.dataset.titlebarInset, "none");
assert.equal(fsWin.__MALTOR_DESKTOP__.initialFullscreen, true);
assert.equal(fsWin.__MALTOR_DESKTOP__.initialWindowFocused, false);

// (c) Synchronous zoom clamping + IPC.
assert.equal(bridge.getZoomFactor(), 1.75);
assert.equal(bridge.setZoomFactor(0.1), 0.75);
assert.equal(bridge.getZoomFactor(), 0.75);
assert.equal(bridge.setZoomFactor(NaN), 1.0);
assert.equal(bridge.getZoomFactor(), 1.0);
assert.equal(bridge.setZoomFactor(5.0), 1.75);
assert.equal(bridge.getZoomFactor(), 1.75);
const zoomCalls = calls.filter((c) => c.cmd === "shell_set_zoom_factor");
assert.equal(zoomCalls.length, 3);
assert.equal(zoomCalls[0].payload.factor, 0.75);
assert.equal(zoomCalls[1].payload.factor, 1.0);
assert.equal(zoomCalls[2].payload.factor, 1.75);

(async () => {{
  const flush = () => new Promise((r) => setImmediate(r));

  // (a1) Unsubscribing BEFORE plugin:event|listen resolves must NEVER call shell_open_target_ready.
  const earlyUnsub = bridge.onOpenTarget(() => {{}});
  assert.equal(calls.filter((c) => c.cmd === "shell_open_target_ready").length, 0);
  const earlyListen = pendingListens.find((l) => l.event === "maltor://open-target");
  assert.ok(earlyListen, "expected listen registration for maltor://open-target");
  earlyUnsub();
  earlyListen.resolve(nextEventId++);
  await flush();
  assert.equal(calls.filter((c) => c.cmd === "shell_open_target_ready").length, 0, "early unsub must not emit ready");
  assert.equal(calls.filter((c) => c.cmd === "plugin:event|unlisten").length, 1, "late listen must unlisten after early unsub");

  // (a2) Normal subscription delays shell_open_target_ready until plugin:event|listen resolves.
  const receivedTargets = [];
  const activeUnsub = bridge.onOpenTarget((t) => receivedTargets.push(t));
  assert.equal(calls.filter((c) => c.cmd === "shell_open_target_ready").length, 0, "ready must wait for listen promise");
  const openListens = pendingListens.filter((l) => l.event === "maltor://open-target");
  const activeListen = openListens[openListens.length - 1];
  activeListen.resolve(nextEventId++);
  await flush();
  assert.equal(calls.filter((c) => c.cmd === "shell_open_target_ready").length, 1, "ready must fire once after listen resolves");
  callbacks.get(activeListen.handler)({{ payload: {{ kind: "url", url: "maltor://settings" }} }});
  assert.deepEqual(receivedTargets, [{{ kind: "url", url: "maltor://settings" }}]);
  activeUnsub();
  assert.equal(calls.filter((c) => c.cmd === "shell_open_target_not_ready").length, 1);

  // (b1) onNotificationClick receives {{ route }} when maltor://notification-click fires.
  const clickedRoutes = [];
  bridge.onNotificationClick((p) => clickedRoutes.push(p));
  const notifListen = pendingListens.find((l) => l.event === "maltor://notification-click");
  assert.ok(notifListen, "expected listen registration for maltor://notification-click");
  notifListen.resolve(nextEventId++);
  await flush();
  callbacks.get(notifListen.handler)({{ payload: {{ route: "/threads/42" }} }});
  assert.deepEqual(clickedRoutes, [{{ route: "/threads/42" }}]);

  // (b2) showNotification suppresses when focused, uses Web Notification when granted, else falls back to native IPC.
  suppressNotification = true;
  await bridge.showNotification({{ title: "Suppressed", body: "No", route: "/a" }});
  assert.equal(calls.filter((c) => c.cmd === "shell_show_notification").length, 0);
  assert.equal(notificationInstances.length, 0);

  suppressNotification = false;
  MockNotification.permission = "default";
  await bridge.showNotification({{ title: "Native", body: "Body", route: "/threads/7" }});
  assert.equal(calls.filter((c) => c.cmd === "shell_show_notification").length, 1);

  MockNotification.permission = "granted";
  await bridge.showNotification({{ title: "Web", body: "Click me", route: "/threads/99" }});
  assert.equal(notificationInstances.length, 1);
  assert.equal(notificationInstances[0].title, "Web");
  notificationInstances[0].onclick();
  await flush();
  const routeCalls = calls.filter((c) => c.cmd === "shell_focus_and_route_notification_click");
  assert.equal(routeCalls.length, 1);
  assert.equal(routeCalls[0].payload.route, "/threads/99");
}})().catch((err) => {{
  console.error(err);
  process.exit(1);
}});
"#,
        script = serde_json::to_string(&rendered_bridge).unwrap(),
        fs_script = serde_json::to_string(&rendered_fullscreen_bridge).unwrap(),
        required_keys = required_keys_json,
    );

    let output = Command::new("node")
        .arg("-e")
        .arg(harness)
        .output()
        .expect("node must be available to execute bridge.js behavioral test");
    assert!(
        output.status.success(),
        "bridge.js behavioral test failed:\nstdout: {}\nstderr: {}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );

    // 3. Minimal capability ACL and explicit CSP invariants.
    let capability_json: serde_json::Value =
        serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
    let permissions: Vec<&str> = capability_json["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();
    assert_eq!(
        permissions,
        vec![
            "core:event:default",
            "core:window:allow-start-dragging",
            "core:window:allow-internal-toggle-maximize",
        ],
        "capabilities/default.json must keep only minimal WebView permissions"
    );

    let conf_json: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let csp = conf_json["app"]["security"]["csp"]
        .as_str()
        .expect("tauri.conf.json must define explicit non-null CSP");
    assert!(csp.contains("default-src 'self'"));
    assert!(csp.contains("object-src 'none'"));

    // 4. Zero business IPC commands in src/commands.rs.
    let commands_src = include_str!("../src/commands.rs");
    for forbidden in [
        "fn create_project",
        "fn delete_project",
        "fn create_thread",
        "fn start_run",
        "fn spawn_pty",
        "fn write_pty",
        "fn run_git",
        "fn query_sqlite",
        "rusqlite",
        "portable_pty",
    ] {
        assert!(
            !commands_src.contains(forbidden),
            "commands.rs must never contain business IPC symbol: {forbidden}"
        );
    }

    // 5. WebView navigation guard pins packaged app origins, allows dev origin only in dev mode,
    // hands external & local-server popups off to the OS browser, and rejects hostile URLs.
    let dev_origin = url::Url::parse("http://127.0.0.1:5173").unwrap();
    assert_eq!(
        classify_webview_navigation(
            &url::Url::parse("tauri://localhost/index.html").unwrap(),
            None
        ),
        WebviewNavigationDecision::AllowInternal
    );
    assert_eq!(
        classify_webview_navigation(
            &url::Url::parse("http://127.0.0.1:5173/").unwrap(),
            Some(&dev_origin)
        ),
        WebviewNavigationDecision::AllowInternal
    );
    assert_eq!(
        classify_webview_navigation(&url::Url::parse("http://127.0.0.1:5173/").unwrap(), None),
        WebviewNavigationDecision::OpenExternal("http://127.0.0.1:5173/".to_owned())
    );
    assert_eq!(
        classify_webview_navigation(
            &url::Url::parse("http://localhost:3000/").unwrap(),
            Some(&dev_origin)
        ),
        WebviewNavigationDecision::OpenExternal("http://localhost:3000/".to_owned())
    );
    assert_eq!(
        classify_webview_popup(&url::Url::parse("http://localhost:3000/").unwrap()),
        WebviewNavigationDecision::OpenExternal("http://localhost:3000/".to_owned())
    );
    assert_eq!(
        classify_webview_navigation(&url::Url::parse("about:blank").unwrap(), None),
        WebviewNavigationDecision::AllowInternal
    );
    assert_eq!(
        classify_webview_navigation(&url::Url::parse("https://maltorai.com/docs").unwrap(), None),
        WebviewNavigationDecision::OpenExternal("https://maltorai.com/docs".to_owned())
    );
    assert_eq!(
        classify_webview_navigation(
            &url::Url::parse("mailto:support@maltorai.com").unwrap(),
            None
        ),
        WebviewNavigationDecision::OpenExternal("mailto:support@maltorai.com".to_owned())
    );
    for denied in [
        "file:///etc/passwd",
        "javascript:alert(1)",
        "data:text/html,<h1>x</h1>",
        "tauri://evil.example/index.html",
        "https://user:pass@example.com/",
        "http://user@127.0.0.1:5173/",
    ] {
        assert_eq!(
            classify_webview_navigation(&url::Url::parse(denied).unwrap(), Some(&dev_origin)),
            WebviewNavigationDecision::Deny,
            "expected Deny for {denied}"
        );
    }
}

#[test]
fn updater_endpoint_resolver_enforces_https_only_fail_closed_and_tauri_config() {
    let default_configured: Vec<String> = DEFAULT_UPDATER_ENDPOINTS
        .iter()
        .map(|s| (*s).to_owned())
        .collect();

    // 1. Reject malformed, non-HTTPS, credentialed, oversized, and empty inputs (fail-closed).
    let oversized = format!(
        "https://releases.maltorai.com/{}",
        "a".repeat(MAX_UPDATER_URL_LENGTH)
    );
    let invalid_cases: Vec<(Option<&str>, Vec<String>, UpdaterConfigError)> = vec![
        (None, vec![], UpdaterConfigError::EmptyEndpoints),
        (Some("   "), vec![], UpdaterConfigError::EmptyEndpoints),
        (
            Some(",,,"),
            default_configured.clone(),
            UpdaterConfigError::EmptyEndpoints,
        ),
        (
            Some("http://releases.maltorai.com/latest.json"),
            default_configured.clone(),
            UpdaterConfigError::InsecureScheme,
        ),
        (
            Some("file:///etc/passwd"),
            default_configured.clone(),
            UpdaterConfigError::InsecureScheme,
        ),
        (
            Some("javascript:alert(1)"),
            default_configured.clone(),
            UpdaterConfigError::InsecureScheme,
        ),
        (
            Some("ftp://releases.maltorai.com/latest.json"),
            default_configured.clone(),
            UpdaterConfigError::InsecureScheme,
        ),
        (
            Some("https://user:pass@releases.maltorai.com/latest.json"),
            default_configured.clone(),
            UpdaterConfigError::CredentialsNotAllowed,
        ),
        (
            Some("https://user@releases.maltorai.com/latest.json"),
            default_configured.clone(),
            UpdaterConfigError::CredentialsNotAllowed,
        ),
        (
            Some("https:///no-host/latest.json"),
            default_configured.clone(),
            UpdaterConfigError::MissingHost,
        ),
        (
            Some("not-a-valid-url"),
            default_configured.clone(),
            UpdaterConfigError::InvalidUrl,
        ),
        (
            Some("https://releases.maltorai.com/latest.json\r\nInjected: 1"),
            default_configured.clone(),
            UpdaterConfigError::UnsafeCharacters,
        ),
        (
            Some("https://releases.maltorai.com/latest.json\0"),
            default_configured.clone(),
            UpdaterConfigError::UnsafeCharacters,
        ),
        (
            Some("https://releases.maltorai.com/latest\x1f.json"),
            default_configured.clone(),
            UpdaterConfigError::UnsafeCharacters,
        ),
        (
            None,
            vec!["https://releases.maltorai.com/with space/latest.json".to_owned()],
            UpdaterConfigError::UnsafeCharacters,
        ),
        (
            Some(oversized.as_str()),
            default_configured.clone(),
            UpdaterConfigError::UrlTooLong,
        ),
    ];

    for (env_override, configured, expected_err) in invalid_cases {
        let actual = resolve_updater_endpoints(env_override, &configured);
        assert_eq!(
            actual,
            Err(expected_err.clone()),
            "expected {expected_err:?} for env={env_override:?} configured={configured:?}"
        );
    }

    // 2. Enforce MAX_UPDATER_ENDPOINTS cap (fail-closed on >8 distinct endpoints).
    let nine_endpoints: Vec<String> = (0..=MAX_UPDATER_ENDPOINTS)
        .map(|i| format!("https://mirror-{i}.maltorai.com/latest.json"))
        .collect();
    assert_eq!(
        resolve_updater_endpoints(None, &nine_endpoints),
        Err(UpdaterConfigError::TooManyEndpoints)
    );

    // 3. Fallback to configured defaults when env override is absent or whitespace-only.
    let from_defaults = resolve_updater_endpoints(None, &default_configured).unwrap();
    assert_eq!(from_defaults.len(), default_configured.len());
    let from_blank_env = resolve_updater_endpoints(Some("   "), &default_configured).unwrap();
    assert_eq!(from_blank_env, from_defaults);

    // 4. Env override precedence, comma/space parsing, deduplication, and Tauri v2 template URLs.
    let overridden = resolve_updater_endpoints(
        Some(
            "https://cn-mirror.maltorai.com/latest.json, https://releases.maltorai.com/{{target}}/{{arch}}/{{current_version}} https://cn-mirror.maltorai.com/latest.json",
        ),
        &default_configured,
    )
    .unwrap();
    let rendered: Vec<&str> = overridden.iter().map(url::Url::as_str).collect();
    assert_eq!(
        rendered,
        vec![
            "https://cn-mirror.maltorai.com/latest.json",
            "https://releases.maltorai.com/%7B%7Btarget%7D%7D/%7B%7Barch%7D%7D/%7B%7Bcurrent_version%7D%7D",
        ]
    );

    // 5. tauri.conf.json locks bundle identifier, deep-link scheme, updater artifact generation,
    // `tauri_plugin_updater::Config` deserialization (preventing missing-pubkey startup crashes),
    // and valid HTTPS endpoints under `releases.maltorai.com`.
    let conf_json: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    assert_eq!(
        conf_json["identifier"],
        serde_json::Value::String("com.maltorai.desktop".to_owned()),
        "tauri.conf.json must use canonical com.maltorai.desktop bundle identifier"
    );
    assert_eq!(
        conf_json["plugins"]["deep-link"]["desktop"]["schemes"],
        serde_json::json!(["maltor"]),
        "tauri.conf.json must keep short maltor:// deep-link scheme"
    );
    assert_eq!(
        conf_json["bundle"]["createUpdaterArtifacts"],
        serde_json::Value::Bool(true),
        "tauri.conf.json must enable bundle.createUpdaterArtifacts"
    );
    let updater_plugin_config: tauri_plugin_updater::Config =
        serde_json::from_value(conf_json["plugins"]["updater"].clone()).expect(
            "tauri.conf.json plugins.updater must deserialize cleanly into tauri_plugin_updater::Config",
        );
    assert!(
        updater_plugin_config.endpoints.len() >= 2,
        "tauri.conf.json should declare primary R2 and GitHub Releases fallback endpoints"
    );
    let conf_endpoints: Vec<String> = conf_json["plugins"]["updater"]["endpoints"]
        .as_array()
        .expect("tauri.conf.json must declare plugins.updater.endpoints array")
        .iter()
        .map(|v| {
            v.as_str()
                .expect("updater endpoint entry must be a string")
                .to_owned()
        })
        .collect();
    let validated_conf_endpoints = resolve_updater_endpoints(None, &conf_endpoints).unwrap();
    assert_eq!(
        validated_conf_endpoints[0].as_str(),
        "https://releases.maltorai.com/latest.json",
        "primary updater endpoint must target releases.maltorai.com"
    );

    // 6. Native updater menu ID and shared `security::validate_https_url` contract.
    assert_eq!(MENU_ID_CHECK_UPDATES, "menu.check-updates");
    let valid_https = validate_https_url("https://releases.maltorai.com/latest.json", 128).unwrap();
    assert_eq!(
        valid_https.as_str(),
        "https://releases.maltorai.com/latest.json"
    );
    let too_long = format!("https://example.com/{}", "a".repeat(64));
    for (input, max_len, expected) in [
        ("", 128, SecurityError::Empty),
        ("   ", 128, SecurityError::ControlCharacters),
        (
            "  https://example.com  ",
            128,
            SecurityError::ControlCharacters,
        ),
        (
            "https://example.com/a b",
            128,
            SecurityError::ControlCharacters,
        ),
        (
            "https://example.com/\r\n",
            128,
            SecurityError::ControlCharacters,
        ),
        (
            "https://example.com/\0",
            128,
            SecurityError::ControlCharacters,
        ),
        (too_long.as_str(), 64, SecurityError::TooLong),
        (
            "http://example.com/latest.json",
            128,
            SecurityError::DisallowedScheme,
        ),
        (
            "ftp://example.com/latest.json",
            128,
            SecurityError::DisallowedScheme,
        ),
        ("file:///etc/passwd", 128, SecurityError::DisallowedScheme),
        ("not-a-url", 128, SecurityError::InvalidUrl),
        ("https:///no-host", 128, SecurityError::MissingHost),
        (
            "https://user:pass@example.com/latest.json",
            128,
            SecurityError::CredentialsNotAllowed,
        ),
        (
            "https://user@example.com/latest.json",
            128,
            SecurityError::CredentialsNotAllowed,
        ),
    ] {
        assert_eq!(
            validate_https_url(input, max_len),
            Err(expected.clone()),
            "unexpected validate_https_url result for {input:?} (max_len={max_len})"
        );
    }
}
