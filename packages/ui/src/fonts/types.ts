export type OfficialSansFontPresetId =
  | "inter"
  | "geist"
  | "ibm-plex-sans"
  | "system";

export type OfficialMonoFontPresetId =
  | "jetbrains-mono"
  | "geist-mono"
  | "ibm-plex-mono"
  | "system";

export type OfficialFontPresetId =
  | OfficialSansFontPresetId
  | OfficialMonoFontPresetId;

export type OfficialProseFontSize = 13 | 14 | 15 | 16;
export type OfficialCodeFontSize = 12 | 13 | 14 | 15 | 16;

/**
 * Persisted font preferences payload.
 * Kept string-typed so future local-font descriptors can be parsed without migrating V1 storage.
 */
export interface FontPreferences {
  sansPresetId: string;
  monoPresetId: string;
  codeLigatures?: boolean | undefined;
  proseFontSize?: number | undefined;
  codeFontSize?: number | undefined;
}

/** Normalized V1 font preferences guaranteed to resolve to official preset IDs and valid size steps. */
export interface ResolvedFontPreferences {
  sansPresetId: OfficialSansFontPresetId;
  monoPresetId: OfficialMonoFontPresetId;
  codeLigatures: boolean;
  proseFontSize: OfficialProseFontSize;
  codeFontSize: OfficialCodeFontSize;
}

/** Optional persistence sync hook invoked when font preferences change. */
export interface FontPreferencesSyncAdapter {
  save?: (prefs: FontPreferences) => void | Promise<void>;
}

export type FontLoadStatus = "ready" | "loading" | "error";

export interface FontStoreSnapshot {
  preferences: ResolvedFontPreferences;
  sansStatus: FontLoadStatus;
  monoStatus: FontLoadStatus;
}

export interface OfficialSansFontPreset {
  readonly id: OfficialSansFontPresetId;
  readonly name: string;
  readonly family: string;
  readonly isDefault: boolean;
  readonly requiresLazyLoad: boolean;
}

export interface OfficialMonoFontPreset {
  readonly id: OfficialMonoFontPresetId;
  readonly name: string;
  readonly family: string;
  readonly isDefault: boolean;
  readonly requiresLazyLoad: boolean;
}

export interface FontStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface FontStorageEventLike {
  readonly key: string | null;
  readonly newValue?: string | null | undefined;
}

export type FontStorageListener = (event: FontStorageEventLike) => void;

export interface FontStorageEventTargetLike {
  addEventListener: (type: "storage", listener: FontStorageListener) => void;
  removeEventListener: (type: "storage", listener: FontStorageListener) => void;
}

export interface FontRootElementLike {
  dataset: {
    fontSans?: string | undefined;
    fontMono?: string | undefined;
    codeLigatures?: string | undefined;
    proseSize?: string | undefined;
    codeSize?: string | undefined;
  };
}

export type FontPresetLoader = (
  presetId: OfficialFontPresetId
) => Promise<void>;

export interface FontEnvironment {
  storage?: FontStorageLike | null | undefined;
  storageEvents?: FontStorageEventTargetLike | null | undefined;
  rootElement?: FontRootElementLike | null | undefined;
  loadPreset?: FontPresetLoader | undefined;
  syncAdapter?: FontPreferencesSyncAdapter | null | undefined;
}
