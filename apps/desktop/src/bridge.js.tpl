(function () {
  "use strict";

  const INIT = __MALTOR_BRIDGE_INIT__;

  if (typeof document !== "undefined" && document && document.documentElement) {
    document.documentElement.dataset.host = "desktop";
    document.documentElement.dataset.titlebarInset = INIT.initialFullscreen
      ? "none"
      : INIT.titlebarInset;
  }

  const EVENT_NATIVE_THEME_CHANGE = "maltor://native-theme-change";
  const EVENT_FULLSCREEN_CHANGE = "maltor://fullscreen-change";
  const EVENT_WINDOW_FOCUS_CHANGE = "maltor://window-focus-change";
  const EVENT_SHELL_COMMAND = "maltor://shell-command";
  const EVENT_ZOOM_CHANGE = "maltor://zoom-change";
  const EVENT_NOTIFICATION_CLICK = "maltor://notification-click";
  const EVENT_OPEN_TARGET = "maltor://open-target";

  const ZOOM_MIN = 0.75;
  const ZOOM_MAX = 1.75;
  const ZOOM_DEFAULT = 1.0;

  function clampZoomFactor(factor) {
    if (typeof factor !== "number" || !Number.isFinite(factor)) {
      return ZOOM_DEFAULT;
    }
    const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, factor));
    return Math.round(clamped * 100) / 100;
  }

  function invoke(cmd, payload) {
    const internals = window.__TAURI_INTERNALS__;
    if (!internals || typeof internals.invoke !== "function") {
      return Promise.reject(new Error("Tauri IPC bridge unavailable"));
    }
    return internals.invoke(cmd, payload || {});
  }

  function listenEvent(eventName, handler, onRegistered) {
    const internals = window.__TAURI_INTERNALS__;
    if (!internals || typeof internals.transformCallback !== "function") {
      return function () {};
    }

    let disposed = false;
    let eventId = null;

    function unregister(id) {
      try {
        if (
          window.__TAURI_EVENT_PLUGIN_INTERNALS__ &&
          typeof window.__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener ===
            "function"
        ) {
          window.__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener(
            eventName,
            id
          );
        }
      } catch (_) {
        // Ignore teardown race when window is closing.
      }
      invoke("plugin:event|unlisten", { event: eventName, eventId: id }).catch(
        function () {}
      );
    }

    const callbackId = internals.transformCallback(function (event) {
      if (!disposed) {
        handler(event && event.payload);
      }
    }, false);

    invoke("plugin:event|listen", {
      event: eventName,
      target: { kind: "Any" },
      handler: callbackId,
    })
      .then(function (id) {
        if (disposed) {
          unregister(id);
        } else {
          eventId = id;
          if (typeof onRegistered === "function") {
            onRegistered();
          }
        }
      })
      .catch(function () {});

    return function () {
      if (disposed) {
        return;
      }
      disposed = true;
      if (eventId !== null) {
        const idToRemove = eventId;
        eventId = null;
        unregister(idToRemove);
      }
    };
  }

  let cachedZoomFactor = clampZoomFactor(INIT.initialZoomFactor);
  let activeOpenTargetListeners = 0;
  let openTargetReadySent = false;

  // Keep local zoom cache synchronized when zoom changes originate from native menus.
  listenEvent(EVENT_ZOOM_CHANGE, function (payload) {
    if (typeof payload === "number" && Number.isFinite(payload)) {
      cachedZoomFactor = clampZoomFactor(payload);
    }
  });

  const bridge = Object.freeze({
    platform: INIT.platform,
    isPackaged: Boolean(INIT.isPackaged),
    titlebarInset: INIT.titlebarInset,
    draggableTitlebar: Boolean(INIT.draggableTitlebar),
    initialFullscreen: Boolean(INIT.initialFullscreen),
    initialWindowFocused: Boolean(INIT.initialWindowFocused),
    menuOwnsWorkspaceShortcuts: Boolean(INIT.menuOwnsWorkspaceShortcuts),

    notifyReady: function () {
      invoke("shell_window_ready").catch(function () {});
    },

    getLocalDaemonCredentials: function () {
      return invoke("shell_get_local_daemon_credentials");
    },

    pickDirectory: function () {
      return invoke("shell_pick_directory");
    },

    openExternal: function (url) {
      return invoke("shell_open_external", { url: url });
    },

    setThemeSource: function (theme, backgroundColor) {
      return invoke("shell_set_theme_source", {
        theme: theme,
        backgroundColor:
          backgroundColor === undefined ? null : backgroundColor,
      });
    },

    getNativeThemeShouldUseDark: function () {
      return invoke("shell_get_native_theme_should_use_dark");
    },

    onNativeThemeChange: function (listener) {
      return listenEvent(EVENT_NATIVE_THEME_CHANGE, function (payload) {
        if (typeof payload === "boolean") {
          listener(payload);
        }
      });
    },

    getFullscreenState: function () {
      return invoke("shell_get_fullscreen_state");
    },

    onFullscreenChange: function (listener) {
      return listenEvent(EVENT_FULLSCREEN_CHANGE, function (payload) {
        if (typeof payload === "boolean") {
          listener(payload);
        }
      });
    },

    isWindowFocused: function () {
      return invoke("shell_is_window_focused");
    },

    onWindowFocusChange: function (listener) {
      return listenEvent(EVENT_WINDOW_FOCUS_CHANGE, function (payload) {
        if (typeof payload === "boolean") {
          listener(payload);
        }
      });
    },

    onShellCommand: function (listener) {
      return listenEvent(EVENT_SHELL_COMMAND, function (payload) {
        if (typeof payload === "string") {
          listener(payload);
        }
      });
    },

    onZoomChange: function (listener) {
      return listenEvent(EVENT_ZOOM_CHANGE, function (payload) {
        if (typeof payload === "number" && Number.isFinite(payload)) {
          const clamped = clampZoomFactor(payload);
          cachedZoomFactor = clamped;
          listener(clamped);
        }
      });
    },

    onNotificationClick: function (listener) {
      return listenEvent(EVENT_NOTIFICATION_CLICK, function (payload) {
        if (payload && typeof payload === "object") {
          listener(payload);
        }
      });
    },

    onOpenTarget: function (listener) {
      let disposed = false;
      activeOpenTargetListeners += 1;

      const unlisten = listenEvent(
        EVENT_OPEN_TARGET,
        function (payload) {
          if (payload && typeof payload === "object") {
            listener(payload);
          }
        },
        function () {
          if (disposed || activeOpenTargetListeners <= 0) {
            return;
          }
          if (!openTargetReadySent) {
            openTargetReadySent = true;
            invoke("shell_open_target_ready").catch(function () {
              openTargetReadySent = false;
            });
          }
        }
      );

      return function () {
        if (disposed) {
          return;
        }
        disposed = true;
        unlisten();
        activeOpenTargetListeners = Math.max(0, activeOpenTargetListeners - 1);
        if (activeOpenTargetListeners === 0 && openTargetReadySent) {
          openTargetReadySent = false;
          invoke("shell_open_target_not_ready").catch(function () {});
        }
      };
    },

    showNotification: function (payload) {
      return invoke("shell_should_suppress_notification")
        .catch(function () {
          return false;
        })
        .then(function (suppressed) {
          if (suppressed) {
            return undefined;
          }
          const NotificationCtor =
            typeof window.Notification === "function"
              ? window.Notification
              : typeof Notification === "function"
                ? Notification
                : null;
          if (
            NotificationCtor &&
            NotificationCtor.permission === "granted" &&
            payload &&
            typeof payload === "object"
          ) {
            const nativeNotification = new NotificationCtor(payload.title, {
              body: payload.body,
            });
            const route =
              typeof payload.route === "string" ? payload.route : null;
            nativeNotification.onclick = function () {
              invoke("shell_focus_and_route_notification_click", {
                route: route,
              }).catch(function () {});
            };
            return undefined;
          }
          return invoke("shell_show_notification", { payload: payload });
        });
    },

    setBadgeCount: function (count) {
      if (typeof count !== "number" || !Number.isFinite(count) || count < 0) {
        return Promise.reject(
          new Error("Badge count must be a non-negative finite number")
        );
      }
      return invoke("shell_set_badge_count", { count: Math.floor(count) });
    },

    setProgressBar: function (state) {
      return invoke("shell_set_progress_bar", { state: state });
    },

    confirmDialog: function (options) {
      return invoke("shell_confirm_dialog", { options: options });
    },

    getLoginItemSettings: function () {
      return invoke("shell_get_login_item_settings");
    },

    setLoginItemSettings: function (openAtLogin) {
      if (typeof openAtLogin !== "boolean") {
        return Promise.reject(new TypeError("openAtLogin must be a boolean"));
      }
      return invoke("shell_set_login_item_settings", {
        openAtLogin: openAtLogin,
      });
    },

    setDocumentState: function (state) {
      return invoke("shell_set_document_state", { documentState: state });
    },

    reportBeforeQuitStatus: function (status) {
      invoke("shell_report_before_quit_status", { status: status }).catch(
        function () {}
      );
    },

    getZoomFactor: function () {
      return cachedZoomFactor;
    },

    setZoomFactor: function (factor) {
      const clamped = clampZoomFactor(factor);
      cachedZoomFactor = clamped;
      invoke("shell_set_zoom_factor", { factor: clamped }).catch(function () {});
      return clamped;
    },
  });

  Object.defineProperty(window, "__MALTOR_DESKTOP__", {
    value: bridge,
    writable: false,
    configurable: false,
    enumerable: true,
  });
})();
