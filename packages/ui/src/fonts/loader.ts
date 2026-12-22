import type { FontPresetLoader, OfficialFontPresetId } from "./types";

type LazyFontPresetId =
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
  presetId === "geist" ||
  presetId === "geist-mono" ||
  presetId === "ibm-plex-sans" ||
  presetId === "ibm-plex-mono";

// Static string literals inside each dynamic import let Vite split every non-default preset
// into an on-demand chunk without bloating the first-paint bundle.
const DEFAULT_FONT_CHUNK_IMPORTERS: FontChunkImporters = {
  geist: async () => {
    await Promise.all([
      import("@fontsource-variable/geist"),
      import("@fontsource-variable/geist/wght-italic.css"),
    ]);
  },
  "geist-mono": async () => {
    await import("@fontsource-variable/geist-mono");
  },
  "ibm-plex-sans": async () => {
    // V1 loads only Latin/Latin-Ext subsets so CJK falls back to system fonts and Cyrillic/Greek/Vietnamese stay unloaded.
    await import("./ibm-plex-sans-latin.css");
  },
  "ibm-plex-mono": async () => {
    // Load only weights 400/500/600; never import the full static package.
    await Promise.all([
      import("@fontsource/ibm-plex-mono/400.css"),
      import("@fontsource/ibm-plex-mono/500.css"),
      import("@fontsource/ibm-plex-mono/600.css"),
    ]);
  },
};

/** Creates a deduplicated on-demand font preset loader with failure cache eviction. */
export const createFontLoader = (
  importers: FontChunkImporters = DEFAULT_FONT_CHUNK_IMPORTERS
): FontPresetLoader => {
  const inflightOrLoaded = new Map<LazyFontPresetId, Promise<void>>();

  return async (presetId: OfficialFontPresetId): Promise<void> => {
    // Default ("inter", "jetbrains-mono") and "system" presets require zero dynamic imports.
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

/** Singleton dynamic loader for official V1 non-default Fontsource presets. */
export const loadFontPreset: FontPresetLoader = createFontLoader();
