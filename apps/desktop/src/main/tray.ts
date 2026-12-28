import fs from "node:fs";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";

import type { MenuItemConstructorOptions, NativeImage } from "electron";
import { Menu, nativeImage, nativeTheme, Tray } from "electron";

import type { DesktopLogger } from "./logger";

export interface DesktopTrayOptions {
  readonly onShowWindow: () => void;
  readonly onOpenSettings?: () => void;
  readonly onCheckForUpdates?: () => void;
  readonly onQuit: () => void;
  readonly iconPath?: string;
  readonly logger: DesktopLogger;
}

export interface DesktopTrayHandle {
  readonly destroy: () => void;
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const encodePngChunk = (type: string, data: Buffer): Buffer => {
  const typeBytes = Buffer.from(type, "ascii");
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBytes.copy(chunk, 4);
  data.copy(chunk, 8);
  const checksum = crc32(chunk.subarray(4, 8 + data.length));
  chunk.writeUInt32BE(checksum, 8 + data.length);
  return chunk;
};

const encodeRgbaPng = (size: number, raw: Buffer): Buffer => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  // 8-bit RGBA color type (6), deflate compression, adaptive filtering, non-interlaced.
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    PNG_SIGNATURE,
    encodePngChunk("IHDR", ihdr),
    encodePngChunk("IDAT", deflateSync(raw)),
    encodePngChunk("IEND", Buffer.alloc(0)),
  ]);
};

const distanceToSegment = (
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number => {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t =
    lenSq === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

const sampleMonogramInside = (nx: number, ny: number): boolean => {
  const strokeHalf = 0.072;
  const leftLeg = distanceToSegment(nx, ny, 0.24, 0.76, 0.24, 0.24);
  const leftDiag = distanceToSegment(nx, ny, 0.24, 0.24, 0.5, 0.58);
  const rightDiag = distanceToSegment(nx, ny, 0.5, 0.58, 0.76, 0.24);
  const rightLeg = distanceToSegment(nx, ny, 0.76, 0.24, 0.76, 0.76);
  return (
    Math.min(leftLeg, leftDiag, rightDiag, rightLeg) <= strokeHalf &&
    ny >= 0.18 &&
    ny <= 0.82
  );
};

// 3x5 crisp bitmap glyphs for compact 16x16 / 32x32 Windows taskbar overlay badges.
const BADGE_GLYPHS: Record<string, readonly string[]> = {
  "0": ["111", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "111"],
  "2": ["111", "001", "111", "100", "111"],
  "3": ["111", "001", "111", "001", "111"],
  "4": ["101", "101", "111", "001", "001"],
  "5": ["111", "100", "111", "001", "111"],
  "6": ["111", "100", "111", "101", "111"],
  "7": ["111", "001", "001", "010", "010"],
  "8": ["111", "101", "111", "101", "111"],
  "9": ["111", "101", "111", "001", "111"],
  "+": ["000", "010", "111", "010", "000"],
};

const formatBadgeText = (count: number): string => {
  const safeCount = Math.max(1, Math.floor(count));
  if (safeCount > 99) {
    return "9+";
  }
  return String(safeCount);
};

const drawBadgeGlyphsOn16Grid = (label: string): Set<string> => {
  const lit = new Set<string>();
  const glyphWidth = 3;
  const glyphHeight = 5;
  const gap = 1;
  const totalWidth = label.length * glyphWidth + (label.length - 1) * gap;
  const startX = Math.floor((16 - totalWidth) / 2);
  const startY = Math.floor((16 - glyphHeight) / 2);

  for (let index = 0; index < label.length; index += 1) {
    const ch = label[index];
    const glyph = ch === undefined ? undefined : BADGE_GLYPHS[ch];
    if (glyph === undefined) {
      continue;
    }
    const baseX = startX + index * (glyphWidth + gap);
    for (let gy = 0; gy < glyphHeight; gy += 1) {
      const row = glyph[gy] ?? "";
      for (let gx = 0; gx < glyphWidth; gx += 1) {
        if (row[gx] === "1") {
          lit.add(`${baseX + gx},${startY + gy}`);
        }
      }
    }
  }
  return lit;
};

/** Generates an anti-aliased monochrome RGBA PNG buffer as fallback when `tray.png` is missing. */
export const buildTrayPngBuffer = (
  size: number,
  rgb: readonly [number, number, number] = [0, 0, 0]
): Buffer => {
  const rowStride = 1 + size * 4;
  const raw = Buffer.alloc(size * rowStride);
  const subSamples = [0.25, 0.75];

  for (let y = 0; y < size; y += 1) {
    const rowOffset = y * rowStride;
    raw[rowOffset] = 0;
    for (let x = 0; x < size; x += 1) {
      let hits = 0;
      for (const sy of subSamples) {
        for (const sx of subSamples) {
          if (sampleMonogramInside((x + sx) / size, (y + sy) / size)) {
            hits += 1;
          }
        }
      }
      const alpha = Math.round((hits / 4) * 255);
      const pixelOffset = rowOffset + 1 + x * 4;
      raw[pixelOffset] = alpha > 0 ? rgb[0] : 0;
      raw[pixelOffset + 1] = alpha > 0 ? rgb[1] : 0;
      raw[pixelOffset + 2] = alpha > 0 ? rgb[2] : 0;
      raw[pixelOffset + 3] = alpha;
    }
  }

  return encodeRgbaPng(size, raw);
};

/** Generates an anti-aliased red circular badge PNG for Windows taskbar `setOverlayIcon` (DI-04). */
export const buildBadgeOverlayPngBuffer = (
  count: number,
  size: 16 | 32 = 16
): Buffer => {
  const rowStride = 1 + size * 4;
  const raw = Buffer.alloc(size * rowStride);
  const scale = size / 16;
  const glyphPixels = drawBadgeGlyphsOn16Grid(formatBadgeText(count));
  const subSamples = [0.25, 0.75];
  const radius = 0.46;
  const fillRgb: readonly [number, number, number] = [220, 38, 38];

  for (let y = 0; y < size; y += 1) {
    const rowOffset = y * rowStride;
    raw[rowOffset] = 0;
    const gridY = Math.floor(y / scale);
    for (let x = 0; x < size; x += 1) {
      const gridX = Math.floor(x / scale);
      const pixelOffset = rowOffset + 1 + x * 4;

      if (glyphPixels.has(`${gridX},${gridY}`)) {
        raw[pixelOffset] = 255;
        raw[pixelOffset + 1] = 255;
        raw[pixelOffset + 2] = 255;
        raw[pixelOffset + 3] = 255;
        continue;
      }

      let hits = 0;
      for (const sy of subSamples) {
        for (const sx of subSamples) {
          const dx = (x + sx) / size - 0.5;
          const dy = (y + sy) / size - 0.5;
          if (Math.hypot(dx, dy) <= radius) {
            hits += 1;
          }
        }
      }
      const alpha = Math.round((hits / 4) * 255);
      raw[pixelOffset] = alpha > 0 ? fillRgb[0] : 0;
      raw[pixelOffset + 1] = alpha > 0 ? fillRgb[1] : 0;
      raw[pixelOffset + 2] = alpha > 0 ? fillRgb[2] : 0;
      raw[pixelOffset + 3] = alpha;
    }
  }

  return encodeRgbaPng(size, raw);
};

/** Builds a 1x/2x `NativeImage` badge for Windows taskbar `setOverlayIcon`. */
export const createBadgeOverlayImage = (count: number): NativeImage => {
  const icon = nativeImage.createEmpty();
  icon.addRepresentation({
    scaleFactor: 1,
    width: 16,
    height: 16,
    buffer: buildBadgeOverlayPngBuffer(count, 16),
  });
  icon.addRepresentation({
    scaleFactor: 2,
    width: 32,
    height: 32,
    buffer: buildBadgeOverlayPngBuffer(count, 32),
  });
  return icon;
};

const resolveDefaultTrayIconCandidates = (): string[] => [
  path.resolve(import.meta.dirname, "../../icons/tray.png"),
  ...(typeof process.resourcesPath === "string"
    ? [path.join(process.resourcesPath, "icons", "tray.png")]
    : []),
];

const loadTrayIconFromAsset = (
  isDarwin: boolean,
  explicitPath?: string
): NativeImage | null => {
  const candidates =
    explicitPath === undefined
      ? resolveDefaultTrayIconCandidates()
      : [explicitPath];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) {
      continue;
    }
    const image = nativeImage.createFromPath(candidate);
    if (!image.isEmpty()) {
      const resized = image.resize({ width: 18, height: 18 });
      if (isDarwin) {
        resized.setTemplateImage(true);
      }
      return resized;
    }
  }
  return null;
};

const createTrayIcon = (
  isDarwin: boolean,
  shouldUseDarkColors: boolean,
  explicitPath?: string
): NativeImage => {
  const assetIcon = loadTrayIconFromAsset(isDarwin, explicitPath);
  if (assetIcon !== null) {
    return assetIcon;
  }
  const glyphRgb: readonly [number, number, number] =
    isDarwin || !shouldUseDarkColors ? [0, 0, 0] : [250, 250, 250];
  const icon = nativeImage.createEmpty();
  icon.addRepresentation({
    scaleFactor: 1,
    width: 16,
    height: 16,
    buffer: buildTrayPngBuffer(16, glyphRgb),
  });
  icon.addRepresentation({
    scaleFactor: 2,
    width: 32,
    height: 32,
    buffer: buildTrayPngBuffer(32, glyphRgb),
  });
  if (isDarwin) {
    icon.setTemplateImage(true);
  }
  return icon;
};

/** Builds the pure system tray context menu template. */
export const buildTrayMenuTemplate = (
  options: Pick<
    DesktopTrayOptions,
    "onShowWindow" | "onOpenSettings" | "onCheckForUpdates" | "onQuit"
  >
): MenuItemConstructorOptions[] => [
  {
    label: "Show Maltor",
    click: () => {
      options.onShowWindow();
    },
  },
  ...(options.onOpenSettings === undefined
    ? []
    : [
        {
          label: "Settings…",
          click: () => {
            options.onOpenSettings?.();
          },
        } satisfies MenuItemConstructorOptions,
      ]),
  ...(options.onCheckForUpdates === undefined
    ? []
    : [
        {
          label: "Check for Updates…",
          click: () => {
            options.onCheckForUpdates?.();
          },
        } satisfies MenuItemConstructorOptions,
      ]),
  { type: "separator" },
  {
    label: "Quit",
    click: () => {
      options.onQuit();
    },
  },
];

export const createDesktopTray = (
  options: DesktopTrayOptions
): DesktopTrayHandle | null => {
  if (process.env.MALTOR_HEADLESS_TRAY === "1") {
    return null;
  }

  try {
    const isDarwin = process.platform === "darwin";
    const tray = new Tray(
      createTrayIcon(
        isDarwin,
        nativeTheme.shouldUseDarkColors,
        options.iconPath
      )
    );
    tray.setToolTip("Maltor");
    tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenuTemplate(options)));
    tray.on("click", () => {
      options.onShowWindow();
    });

    const handleThemeUpdated = (): void => {
      if (isDarwin || tray.isDestroyed()) {
        return;
      }
      tray.setImage(
        createTrayIcon(false, nativeTheme.shouldUseDarkColors, options.iconPath)
      );
    };

    if (!isDarwin) {
      nativeTheme.on("updated", handleThemeUpdated);
    }

    return {
      destroy: () => {
        if (!isDarwin) {
          nativeTheme.off("updated", handleThemeUpdated);
        }
        if (!tray.isDestroyed()) {
          tray.destroy();
        }
      },
    };
  } catch (error) {
    options.logger.warn(
      "System tray could not be initialized in this environment",
      { error }
    );
    return null;
  }
};
