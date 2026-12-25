import type { FontPresetLoader, OfficialFontPresetId } from "./types";

type LazyFontPresetId =
  | "inter"
  | "jetbrains-mono"
  | "geist"
  | "geist-mono"
  | "ibm-plex-sans"
  | "ibm-plex-mono";

export type FontChunkImporters = Record<
  LazyFontPresetId,
  () => Promise<unknown>
>;

const isLazyFontPresetId = (
  presetId: OfficialFontPresetId
): presetId is LazyFontPresetId =>
  presetId === "inter" ||
  presetId === "jetbrains-mono" ||
  presetId === "geist" ||
  presetId === "geist-mono" ||
  presetId === "ibm-plex-sans" ||
  presetId === "ibm-plex-mono";

// Static string literals inside each dynamic import let Vite split every web font preset
// into an on-demand chunk so the default "system" fonts incur 0 KB first-paint font overhead.
const DEFAULT_FONT_CHUNK_IMPORTERS: FontChunkImporters = {
  inter: async () => {
    await import("./inter-latin.css");
  },
  "jetbrains-mono": async () => {
    await import("./jetbrains-mono-latin.css");
  },
  geist: async () => {
    await import("./geist-latin.css");
  },
  "geist-mono": async () => {
    await import("./geist-mono-latin.css");
  },
  "ibm-plex-sans": async () => {
    // Load only Latin subsets so CJK falls back to system fonts and Cyrillic/Greek/Vietnamese stay unloaded.
    await import("./ibm-plex-sans-latin.css");
  },
  "ibm-plex-mono": async () => {
    // Load only Latin woff2 weights 400/500/600; never pull legacy .woff or unused subsets.
    await import("./ibm-plex-mono-latin.css");
  },
};

/** Creates a deduplicated on-demand font preset loader with failure cache eviction. */
export const createFontLoader = (
  importers: FontChunkImporters = DEFAULT_FONT_CHUNK_IMPORTERS
): FontPresetLoader => {
  const inflightOrLoaded = new Map<LazyFontPresetId, Promise<void>>();

  return async (presetId: OfficialFontPresetId): Promise<void> => {
    // Default "system" presets resolve directly to host OS system fonts with zero network/chunk loads.
    if (!isLazyFontPresetId(presetId)) {
      return;
    }

    const existing = inflightOrLoaded.get(presetId);
    if (existing !== undefined) {
      await existing;
      return;
    }

    const loadPromise = (async (): Promise<void> => {
      try {
        await importers[presetId]();
      } catch (error) {
        inflightOrLoaded.delete(presetId);
        throw error;
      }
    })();

    inflightOrLoaded.set(presetId, loadPromise);
    await loadPromise;
  };
};

/** Singleton dynamic loader for official V1 non-system Fontsource presets. */
export const loadFontPreset: FontPresetLoader = createFontLoader();
