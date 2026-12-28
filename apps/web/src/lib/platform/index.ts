export {
  extractTargetBasename,
  formatAppWindowTitle,
  getDesktopBridge,
  getHostLoginItemSettings,
  getHostPlatform,
  getHostShellCapabilities,
  notifyDesktopWindowReady,
  openExternalUrl,
  setHostLoginItemSettings,
  subscribeDesktopShellBindings,
  syncHostDocumentTitle,
  useHostFullscreen,
} from "./host";
export type { AnyDesktopPlatform, DesktopShellGuardBridge } from "./runtime";
export {
  guardUnhandledFileDrop,
  installDesktopShellGuards,
  isLinuxPlatform,
  isMacPlatform,
  isWindowsPlatform,
  normalizeHostPlatform,
  resolveHostTitlebarInset,
} from "./runtime";
