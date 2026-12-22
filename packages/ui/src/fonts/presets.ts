import type {
  OfficialCodeFontSize,
  OfficialFontPresetId,
  OfficialMonoFontPreset,
  OfficialMonoFontPresetId,
  OfficialProseFontSize,
  OfficialSansFontPreset,
  OfficialSansFontPresetId,
  ResolvedFontPreferences,
} from "./types";

export const DEFAULT_SANS_PRESET_ID: OfficialSansFontPresetId = "inter";
export const DEFAULT_MONO_PRESET_ID: OfficialMonoFontPresetId =
  "jetbrains-mono";
export const DEFAULT_CODE_LIGATURES = false;
export const PROSE_FONT_SIZE_OPTIONS: readonly OfficialProseFontSize[] = [
  13, 14, 15, 16,
];
export const CODE_FONT_SIZE_OPTIONS: readonly OfficialCodeFontSize[] = [
  12, 13, 14, 15, 16,
];
export const DEFAULT_PROSE_FONT_SIZE: OfficialProseFontSize = 14;
export const DEFAULT_CODE_FONT_SIZE: OfficialCodeFontSize = 13;

/** Official V1 sans-serif presets supported by `@maltor/ui`. */
export const OFFICIAL_SANS_PRESETS: readonly OfficialSansFontPreset[] = [
  {
    id: "inter",
    name: "Inter",
    family: "Inter Variable",
    isDefault: true,
    requiresLazyLoad: false,
  },
  {
    id: "geist",
    name: "Geist",
    family: "Geist Variable",
    isDefault: false,
    requiresLazyLoad: true,
  },
  {
    id: "ibm-plex-sans",
    name: "IBM Plex Sans",
    family: "IBM Plex Sans Variable",
    isDefault: false,
    requiresLazyLoad: true,
  },
  {
    id: "system",
    name: "System Sans",
    family: "system-ui",
    isDefault: false,
    requiresLazyLoad: false,
  },
];

/** Official V1 monospace presets supported by `@maltor/ui`. */
export const OFFICIAL_MONO_PRESETS: readonly OfficialMonoFontPreset[] = [
  {
    id: "jetbrains-mono",
    name: "JetBrains Mono",
    family: "JetBrains Mono Variable",
    isDefault: true,
    requiresLazyLoad: false,
  },
  {
    id: "geist-mono",
    name: "Geist Mono",
    family: "Geist Mono Variable",
    isDefault: false,
    requiresLazyLoad: true,
  },
  {
    id: "ibm-plex-mono",
    name: "IBM Plex Mono",
    family: "IBM Plex Mono",
    isDefault: false,
    requiresLazyLoad: true,
  },
  {
    id: "system",
    name: "System Mono",
    family: "ui-monospace",
    isDefault: false,
    requiresLazyLoad: false,
  },
];

const OFFICIAL_SANS_ID_SET = new Set<string>(
  OFFICIAL_SANS_PRESETS.map((preset) => preset.id)
);
const OFFICIAL_MONO_ID_SET = new Set<string>(
  OFFICIAL_MONO_PRESETS.map((preset) => preset.id)
);
const LAZY_FONT_PRESET_ID_SET = new Set<string>([
  ...OFFICIAL_SANS_PRESETS.filter((preset) => preset.requiresLazyLoad).map(
    (preset) => preset.id
  ),
  ...OFFICIAL_MONO_PRESETS.filter((preset) => preset.requiresLazyLoad).map(
    (preset) => preset.id
  ),
]);

const extractCandidatePresetId = (input: unknown): string | null => {
  if (typeof input === "string") {
    return input;
  }
  // Forward-compatible with future `{ kind: "local", family, fallbackPresetId }` descriptors
  // so V1 safely degrades to the declared official fallback without migrating saved records.
  if (typeof input === "object" && input !== null && !Array.isArray(input)) {
    const kind: unknown = Reflect.get(input, "kind");
    const fallbackPresetId: unknown = Reflect.get(input, "fallbackPresetId");
    if (kind === "local" && typeof fallbackPresetId === "string") {
      return fallbackPresetId;
    }
  }
  return null;
};

/** Checks whether an unknown value is an official V1 sans preset ID. */
export const isOfficialSansPresetId = (
  value: unknown
): value is OfficialSansFontPresetId =>
  typeof value === "string" && OFFICIAL_SANS_ID_SET.has(value);

/** Checks whether an unknown value is an official V1 mono preset ID. */
export const isOfficialMonoPresetId = (
  value: unknown
): value is OfficialMonoFontPresetId =>
  typeof value === "string" && OFFICIAL_MONO_ID_SET.has(value);

/** Resolves an arbitrary sans preset value to a valid official V1 preset ID, defaulting to `"inter"`. */
export const resolveSansPresetId = (
  input: unknown
): OfficialSansFontPresetId => {
  const candidate = extractCandidatePresetId(input);
  if (candidate !== null && isOfficialSansPresetId(candidate)) {
    return candidate;
  }
  return DEFAULT_SANS_PRESET_ID;
};

/** Resolves an arbitrary mono preset value to a valid official V1 preset ID, defaulting to `"jetbrains-mono"`. */
export const resolveMonoPresetId = (
  input: unknown
): OfficialMonoFontPresetId => {
  const candidate = extractCandidatePresetId(input);
  if (candidate !== null && isOfficialMonoPresetId(candidate)) {
    return candidate;
  }
  return DEFAULT_MONO_PRESET_ID;
};

/** Resolves an arbitrary prose font size into a supported step (`13–16px`), defaulting to `14`. */
export const resolveProseFontSize = (input: unknown): OfficialProseFontSize => {
  if (typeof input === "number") {
    const matched = PROSE_FONT_SIZE_OPTIONS.find((size) => size === input);
    if (matched !== undefined) {
      return matched;
    }
  }
  return DEFAULT_PROSE_FONT_SIZE;
};

/** Resolves an arbitrary code/terminal font size into a supported step (`12–16px`), defaulting to `13`. */
export const resolveCodeFontSize = (input: unknown): OfficialCodeFontSize => {
  if (typeof input === "number") {
    const matched = CODE_FONT_SIZE_OPTIONS.find((size) => size === input);
    if (matched !== undefined) {
      return matched;
    }
  }
  return DEFAULT_CODE_FONT_SIZE;
};

/** Normalizes arbitrary persisted/external font preferences without discarding valid sibling fields. */
export const normalizeFontPreferences = (
  input: unknown
): ResolvedFontPreferences => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {
      sansPresetId: DEFAULT_SANS_PRESET_ID,
      monoPresetId: DEFAULT_MONO_PRESET_ID,
      codeLigatures: DEFAULT_CODE_LIGATURES,
      proseFontSize: DEFAULT_PROSE_FONT_SIZE,
      codeFontSize: DEFAULT_CODE_FONT_SIZE,
    };
  }
  const rawSans: unknown = Reflect.get(input, "sansPresetId");
  const rawMono: unknown = Reflect.get(input, "monoPresetId");
  const rawLigatures: unknown = Reflect.get(input, "codeLigatures");
  const rawProseSize: unknown = Reflect.get(input, "proseFontSize");
  const rawCodeSize: unknown = Reflect.get(input, "codeFontSize");
  return {
    sansPresetId: resolveSansPresetId(rawSans),
    monoPresetId: resolveMonoPresetId(rawMono),
    codeLigatures:
      typeof rawLigatures === "boolean" ? rawLigatures : DEFAULT_CODE_LIGATURES,
    proseFontSize: resolveProseFontSize(rawProseSize),
    codeFontSize: resolveCodeFontSize(rawCodeSize),
  };
};

/** Returns `true` when the preset requires an on-demand Fontsource chunk import. */
export const requiresLazyFontLoad = (presetId: OfficialFontPresetId): boolean =>
  LAZY_FONT_PRESET_ID_SET.has(presetId);
