/**
 * Thin-shell IPC channel registry shared by `main` and `preload`.
 * Keep this module pure string constants with zero Node/Electron imports
 * so `sandbox: true` preload bundles cleanly via `electron-vite`.
 */
export const SHELL_IPC_CHANNELS = {
  invoke: {
    getLocalDaemonCredentials: "shell:get-local-daemon-credentials",
    pickDirectory: "shell:pick-directory",
    openExternal: "shell:open-external",
    setThemeSource: "shell:set-theme-source",
    getNativeThemeShouldUseDark: "shell:get-native-theme-should-use-dark",
    getFullscreenState: "shell:get-fullscreen-state",
    getWindowFocusState: "shell:get-window-focus-state",
    showNotification: "shell:show-notification",
    setBadgeCount: "shell:set-badge-count",
    setProgressBar: "shell:set-progress-bar",
    confirmDialog: "shell:confirm-dialog",
    getLoginItemSettings: "shell:get-login-item-settings",
    setLoginItemSettings: "shell:set-login-item-settings",
    setDocumentState: "shell:set-document-state",
  },
  send: {
    syncZoomFactor: "shell:sync-zoom-factor",
    reportBeforeQuitStatus: "shell:report-before-quit-status",
    openTargetReady: "shell:open-target-ready",
    openTargetNotReady: "shell:open-target-not-ready",
    windowReady: "shell:window-ready",
  },
  event: {
    nativeThemeChange: "shell:native-theme-change",
    fullscreenChange: "shell:fullscreen-change",
    windowFocusChange: "shell:window-focus-change",
    shellCommand: "shell:command",
    zoomChange: "shell:zoom-change",
    notificationClick: "shell:notification-click",
    openTarget: "shell:open-target",
  },
} as const;
