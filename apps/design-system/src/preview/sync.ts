import type {
  OfficialCodeFontSize,
  OfficialMonoFontPresetId,
  OfficialProseFontSize,
  OfficialSansFontPresetId,
} from "@maltor/ui/fonts/types";
import type {
  CodeThemeId,
  MaltorThemePack,
  ThemePreference,
} from "@maltor/ui/theme";

import type { SupportedLanguage } from "../i18n";

export const PREVIEW_SYNC_MESSAGE_TYPE = "maltor:design-system:sync";
export const PREVIEW_READY_MESSAGE_TYPE = "maltor:design-system:ready";

/** Complete live workbench state synchronized into isolated `/preview/*` iframes via same-origin `postMessage`. */
export interface PreviewSyncPayload {
  type: typeof PREVIEW_SYNC_MESSAGE_TYPE;
  theme: ThemePreference;
  activePackId: string;
  customPacks: readonly MaltorThemePack[];
  previewPack?: MaltorThemePack | null;
  codeThemeId: CodeThemeId;
  sansPresetId: OfficialSansFontPresetId;
  monoPresetId: OfficialMonoFontPresetId;
  codeLigatures: boolean;
  proseFontSize: OfficialProseFontSize;
  codeFontSize: OfficialCodeFontSize;
  language: SupportedLanguage;
  state?: string | null;
  variant?: string | null;
  breakMode?: boolean;
}

export interface PreviewReadyMessage {
  type: typeof PREVIEW_READY_MESSAGE_TYPE;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Type guard validating same-origin sync messages sent from the workbench shell to preview iframes. */
export const isPreviewSyncPayload = (
  value: unknown
): value is PreviewSyncPayload => {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.type === PREVIEW_SYNC_MESSAGE_TYPE &&
    typeof value.theme === "string" &&
    typeof value.activePackId === "string" &&
    Array.isArray(value.customPacks) &&
    typeof value.codeThemeId === "string" &&
    typeof value.sansPresetId === "string" &&
    typeof value.monoPresetId === "string" &&
    typeof value.codeLigatures === "boolean" &&
    typeof value.proseFontSize === "number" &&
    typeof value.codeFontSize === "number" &&
    (value.language === "en" || value.language === "zh-CN")
  );
};

/** Type guard validating handshake messages sent from a mounted preview iframe to its parent shell. */
export const isPreviewReadyMessage = (
  value: unknown
): value is PreviewReadyMessage =>
  isRecord(value) && value.type === PREVIEW_READY_MESSAGE_TYPE;
