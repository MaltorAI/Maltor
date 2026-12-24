import type {
  OfficialCodeFontSize,
  OfficialMonoFontPresetId,
  OfficialProseFontSize,
  OfficialSansFontPresetId,
} from "@maltor/ui/fonts/types";
import type { AccentId, CodeThemeId, ThemePreference } from "@maltor/ui/theme";

export const PREVIEW_SYNC_MESSAGE_TYPE = "maltor:design-system:sync";
export const PREVIEW_READY_MESSAGE_TYPE = "maltor:design-system:ready";

/** Live workbench state synced into isolated `/preview/*` iframes via same-origin `postMessage`. */
export interface PreviewSyncPayload {
  readonly type: typeof PREVIEW_SYNC_MESSAGE_TYPE;
  readonly theme: ThemePreference;
  readonly activePackId: string;
  readonly accentId: AccentId;
  readonly codeThemeId: CodeThemeId;
  readonly sansPresetId: OfficialSansFontPresetId;
  readonly monoPresetId: OfficialMonoFontPresetId;
  readonly codeLigatures: boolean;
  readonly proseFontSize: OfficialProseFontSize;
  readonly codeFontSize: OfficialCodeFontSize;
  readonly caseName: string | null;
}

export interface PreviewReadyMessage {
  readonly type: typeof PREVIEW_READY_MESSAGE_TYPE;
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
    typeof value.accentId === "string" &&
    typeof value.codeThemeId === "string" &&
    typeof value.sansPresetId === "string" &&
    typeof value.monoPresetId === "string" &&
    typeof value.codeLigatures === "boolean" &&
    typeof value.proseFontSize === "number" &&
    typeof value.codeFontSize === "number" &&
    (value.caseName === null || typeof value.caseName === "string")
  );
};

/** Type guard validating handshake messages sent from a mounted preview iframe to its parent shell. */
export const isPreviewReadyMessage = (
  value: unknown
): value is PreviewReadyMessage =>
  isRecord(value) && value.type === PREVIEW_READY_MESSAGE_TYPE;
