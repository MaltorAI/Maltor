// @vitest-environment happy-dom

import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ComposerImageLightboxProps,
  ComposerLightboxImage,
} from "./image-lightbox";
import {
  clampLightboxPan,
  ComposerImageLightbox,
  computeActualPixelScale,
  DEFAULT_IMAGE_LIGHTBOX_LABELS,
  MAX_LIGHTBOX_SCALE,
  MIN_LIGHTBOX_SCALE,
  zoomAtCursor,
} from "./image-lightbox";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const IMAGES: readonly ComposerLightboxImage[] = [
  {
    id: "img-1",
    src: "https://example.com/first.png",
    filename: "architecture-overview-very-long-filename.png",
    sizeBytes: 2048,
    width: 800,
    height: 600,
  },
  {
    id: "img-2",
    src: "https://example.com/second.png",
    filename: "trace-screenshot.png",
    sizeBytes: 1_572_864,
  },
  {
    id: "img-3",
    src: "https://example.com/third.png",
    filename: "terminal-output.png",
    sizeBytes: 512,
    width: 1200,
    height: 900,
  },
];

const requireEl = (selector: string): HTMLElement => {
  const el = document.body.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

const requireImage = (selector: string): HTMLImageElement => {
  const el = document.body.querySelector(selector);
  if (!(el instanceof HTMLImageElement)) {
    throw new TypeError(`Expected HTMLImageElement matching "${selector}"`);
  }
  return el;
};

const requireButton = (selector: string): HTMLButtonElement => {
  const el = document.body.querySelector(selector);
  if (!(el instanceof HTMLButtonElement)) {
    throw new TypeError(`Expected HTMLButtonElement matching "${selector}"`);
  }
  return el;
};

const requireButtonByLabel = (label: string): HTMLButtonElement => {
  const el = document.body.querySelector(`button[aria-label="${label}"]`);
  if (!(el instanceof HTMLButtonElement)) {
    throw new TypeError(`Expected button with aria-label="${label}"`);
  }
  return el;
};

const createRect = (
  left: number,
  top: number,
  width: number,
  height: number
): DOMRect => ({
  x: left,
  y: top,
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
  toJSON: () => ({}),
});

const mockStageAndImageGeometry = (
  stage: HTMLElement,
  img: HTMLImageElement,
  {
    viewportWidth = 1000,
    viewportHeight = 800,
    baseWidth = 800,
    baseHeight = 600,
  }: {
    readonly viewportWidth?: number;
    readonly viewportHeight?: number;
    readonly baseWidth?: number;
    readonly baseHeight?: number;
  } = {}
): void => {
  vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(
    createRect(0, 0, viewportWidth, viewportHeight)
  );
  Object.defineProperty(img, "offsetWidth", {
    value: baseWidth,
    configurable: true,
  });
  Object.defineProperty(img, "offsetHeight", {
    value: baseHeight,
    configurable: true,
  });
  vi.spyOn(img, "getBoundingClientRect").mockReturnValue(
    createRect(
      (viewportWidth - baseWidth) / 2,
      (viewportHeight - baseHeight) / 2,
      baseWidth,
      baseHeight
    )
  );
};

const dispatchKey = (
  target: EventTarget,
  key: string,
  init: KeyboardEventInit = {}
): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
};

const dispatchPointer = (
  target: EventTarget,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  init: PointerEventInit = {}
): PointerEvent => {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    pointerId: 1,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
};

const createWheelEvent = ({
  deltaY,
  clientX,
  clientY,
  ctrlKey = false,
}: {
  readonly deltaY: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly ctrlKey?: boolean;
}): WheelEvent => {
  const event = new WheelEvent("wheel", {
    deltaY,
    ctrlKey,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(event, "clientX", {
    value: clientX,
    configurable: true,
  });
  Object.defineProperty(event, "clientY", {
    value: clientY,
    configurable: true,
  });
  return event;
};

const parseTransform = (
  transform: string
): { readonly x: number; readonly y: number; readonly scale: number } => {
  const match =
    /^translate3d\((?<x>-?\d+(?:\.\d+)?)px,\s*(?<y>-?\d+(?:\.\d+)?)px,\s*0(?:px)?\)\s*scale\((?<scale>-?\d+(?:\.\d+)?)\)$/u.exec(
      transform.trim()
    );
  if (match?.groups === undefined) {
    throw new TypeError(`Unexpected GPU transform string: "${transform}"`);
  }
  return {
    x: Number(match.groups.x),
    y: Number(match.groups.y),
    scale: Number(match.groups.scale),
  };
};

const flushMicrotasks = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
  });
};

const stopBubble = (event: KeyboardEvent): void => {
  event.stopPropagation();
};

const GalleryHarness = () => {
  const [index, setIndex] = useState<number | null>(0);
  return (
    <ComposerImageLightbox
      images={IMAGES}
      index={index}
      onIndexChange={setIndex}
    />
  );
};

interface RemovableHarnessProps {
  readonly initialIndex: number;
  readonly onRemoved: (id: string) => void;
  readonly onRestoreFocus: () => void;
}

const RemovableHarness = ({
  initialIndex,
  onRemoved,
  onRestoreFocus,
}: RemovableHarnessProps) => {
  const [items, setItems] = useState<readonly ComposerLightboxImage[]>(IMAGES);
  const [index, setIndex] = useState<number | null>(initialIndex);
  return (
    <ComposerImageLightbox
      images={items}
      index={index}
      onCloseRestoreFocus={onRestoreFocus}
      onIndexChange={setIndex}
      onRemove={(id) => {
        onRemoved(id);
        setItems((prev) => prev.filter((item) => item.id !== id));
      }}
    />
  );
};

describe("lightbox GPU math helpers", () => {
  it("clamps pan to zero when scaled image fits within the viewport", () => {
    expect(
      clampLightboxPan({
        x: 120,
        y: -80,
        scale: 1,
        baseWidth: 800,
        baseHeight: 600,
        viewportWidth: 1000,
        viewportHeight: 800,
      })
    ).toStrictEqual({ x: 0, y: 0 });
  });

  it("clamps pan symmetrically to overflow bounds when zoomed past viewport", () => {
    expect(
      clampLightboxPan({
        x: 450,
        y: -350,
        scale: 2,
        baseWidth: 800,
        baseHeight: 600,
        viewportWidth: 1000,
        viewportHeight: 800,
      })
    ).toStrictEqual({ x: 300, y: -200 });

    expect(
      clampLightboxPan({
        x: -120,
        y: 75,
        scale: 2,
        baseWidth: 800,
        baseHeight: 600,
        viewportWidth: 1000,
        viewportHeight: 800,
      })
    ).toStrictEqual({ x: -120, y: 75 });
  });

  it("keeps the image point under the cursor stationary when zooming", () => {
    expect(
      zoomAtCursor({
        currentScale: 1,
        nextScale: 2,
        currentX: 0,
        currentY: 0,
        cursorX: 700,
        cursorY: 500,
        centerX: 500,
        centerY: 400,
      })
    ).toStrictEqual({ scale: 2, x: -200, y: -100 });

    expect(
      zoomAtCursor({
        currentScale: 2,
        nextScale: 10,
        currentX: 0,
        currentY: 0,
        cursorX: 500,
        cursorY: 400,
        centerX: 500,
        centerY: 400,
      })
    ).toStrictEqual({ scale: MAX_LIGHTBOX_SCALE, x: 0, y: 0 });

    expect(
      zoomAtCursor({
        currentScale: 2,
        nextScale: 0.5,
        currentX: -200,
        currentY: -100,
        cursorX: 700,
        cursorY: 500,
        centerX: 500,
        centerY: 400,
      })
    ).toStrictEqual({ scale: MIN_LIGHTBOX_SCALE, x: 0, y: 0 });
  });

  it("computes clamped 1:1 actual pixel scale with a 2x fallback", () => {
    expect(
      computeActualPixelScale({
        naturalWidth: 1600,
        naturalHeight: 1200,
        baseWidth: 800,
        baseHeight: 600,
      })
    ).toBe(2);

    expect(
      computeActualPixelScale({
        naturalWidth: 5000,
        naturalHeight: 3000,
        baseWidth: 500,
        baseHeight: 300,
      })
    ).toBe(MAX_LIGHTBOX_SCALE);

    expect(
      computeActualPixelScale({
        naturalWidth: 400,
        naturalHeight: 300,
        baseWidth: 800,
        baseHeight: 600,
      })
    ).toBe(MIN_LIGHTBOX_SCALE);

    expect(
      computeActualPixelScale({
        naturalWidth: undefined,
        naturalHeight: undefined,
        baseWidth: 800,
        baseHeight: 600,
      })
    ).toBe(2);

    expect(
      computeActualPixelScale({
        naturalWidth: 1600,
        naturalHeight: 1200,
        baseWidth: 0,
        baseHeight: 0,
      })
    ).toBe(2);
  });
});

describe(ComposerImageLightbox, () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  const renderLightbox = (props: ComposerImageLightboxProps): void => {
    act(() => {
      root.render(<ComposerImageLightbox {...props} />);
    });
  };

  it("stays closed when index is null, negative, or out of range", () => {
    const onIndexChange = vi.fn<(next: number | null) => void>();

    renderLightbox({ images: IMAGES, index: null, onIndexChange });
    expect(
      document.body.querySelector('[data-slot="image-lightbox"]')
    ).toBeNull();

    renderLightbox({ images: IMAGES, index: -1, onIndexChange });
    expect(
      document.body.querySelector('[data-slot="image-lightbox"]')
    ).toBeNull();

    renderLightbox({ images: IMAGES, index: 3, onIndexChange });
    expect(
      document.body.querySelector('[data-slot="image-lightbox"]')
    ).toBeNull();

    renderLightbox({ images: [], index: 0, onIndexChange });
    expect(
      document.body.querySelector('[data-slot="image-lightbox"]')
    ).toBeNull();
  });

  it("renders dark-scrim semantic classes, filename, and counter", () => {
    renderLightbox({
      images: IMAGES,
      index: 0,
      onIndexChange: vi.fn<(next: number | null) => void>(),
    });

    const dialog = requireEl('[data-slot="image-lightbox"]');
    const title = requireEl('[data-slot="dialog-title"]');
    expect(dialog.className).toContain("bg-scrim");
    expect(dialog.className).toContain("text-scrim-foreground");
    expect(title.textContent).toBe(IMAGES[0]?.filename);
    expect(title.getAttribute("title")).toBe(IMAGES[0]?.filename);
    expect(requireEl('[data-slot="image-lightbox-counter"]').textContent).toBe(
      "1 / 3"
    );
  });

  it("formats metadata and updates dimensions on image load", () => {
    renderLightbox({
      images: IMAGES,
      index: 0,
      onIndexChange: vi.fn<(next: number | null) => void>(),
    });

    const meta = requireEl('[data-slot="image-lightbox-meta"]');
    expect(meta.textContent).toBe("800 × 600 · 2.0 KB");

    const img = requireImage('[data-slot="image-lightbox-image"]');
    Object.defineProperty(img, "naturalWidth", {
      value: 1600,
      configurable: true,
    });
    Object.defineProperty(img, "naturalHeight", {
      value: 1200,
      configurable: true,
    });
    act(() => {
      img.dispatchEvent(new Event("load", { bubbles: true }));
    });
    expect(meta.textContent).toBe("1600 × 1200 · 2.0 KB");
  });

  it("hides counter and navigation buttons for a single image", () => {
    renderLightbox({
      images: IMAGES.slice(0, 1),
      index: 0,
      onIndexChange: vi.fn<(next: number | null) => void>(),
    });

    expect(
      document.body.querySelector('[data-slot="image-lightbox-counter"]')
    ).toBeNull();
    expect(
      document.body.querySelector('[data-slot="image-lightbox-prev"]')
    ).toBeNull();
    expect(
      document.body.querySelector('[data-slot="image-lightbox-next"]')
    ).toBeNull();
  });

  it("supports +, =, -, _, and 0 keyboard shortcuts with GPU transforms", () => {
    renderLightbox({
      images: IMAGES,
      index: 0,
      onIndexChange: vi.fn<(next: number | null) => void>(),
    });

    const canvas = requireEl('[data-slot="image-lightbox-canvas"]');
    const readout = requireButton('[data-slot="image-lightbox-zoom-readout"]');
    expect(readout.textContent).toBe(DEFAULT_IMAGE_LIGHTBOX_LABELS.zoomFit);

    act(() => {
      dispatchKey(window, "+");
    });
    expect(parseTransform(canvas.style.transform).scale).toBeCloseTo(1.25, 2);
    expect(readout.textContent).toBe("125%");

    act(() => {
      dispatchKey(window, "=");
      dispatchKey(window, "-");
      dispatchKey(window, "_");
    });
    expect(parseTransform(canvas.style.transform)).toStrictEqual({
      x: 0,
      y: 0,
      scale: 1,
    });

    act(() => {
      requireButton('[data-slot="image-lightbox-zoom-in"]').click();
      dispatchKey(window, "0");
    });
    expect(parseTransform(canvas.style.transform)).toStrictEqual({
      x: 0,
      y: 0,
      scale: 1,
    });
  });

  it("toggles 1:1 natural scale and double-click Fit<->200%", () => {
    renderLightbox({
      images: IMAGES,
      index: 0,
      onIndexChange: vi.fn<(next: number | null) => void>(),
    });

    const stage = requireEl('[data-slot="image-lightbox-stage"]');
    const canvas = requireEl('[data-slot="image-lightbox-canvas"]');
    const img = requireImage('[data-slot="image-lightbox-image"]');
    mockStageAndImageGeometry(stage, img, {
      viewportWidth: 1000,
      viewportHeight: 800,
      baseWidth: 400,
      baseHeight: 300,
    });

    // 1 key toggles true 1:1 natural scale (800 / 400 = 2.0) and back to Fit.
    act(() => {
      dispatchKey(window, "1");
    });
    expect(parseTransform(canvas.style.transform).scale).toBe(2);

    act(() => {
      dispatchKey(window, "1");
    });
    expect(parseTransform(canvas.style.transform).scale).toBe(1);

    // Double-click zooms to 200% and toggles back to Fit on second double-click.
    act(() => {
      canvas.dispatchEvent(
        new MouseEvent("dblclick", {
          bubbles: true,
          cancelable: true,
          clientX: 600,
          clientY: 450,
        })
      );
    });
    expect(parseTransform(canvas.style.transform).scale).toBe(2);

    act(() => {
      canvas.dispatchEvent(
        new MouseEvent("dblclick", {
          bubbles: true,
          cancelable: true,
          clientX: 600,
          clientY: 450,
        })
      );
    });
    expect(parseTransform(canvas.style.transform)).toStrictEqual({
      x: 0,
      y: 0,
      scale: 1,
    });
  });

  it("zooms smoothly around the cursor on wheel and trackpad pinch", () => {
    renderLightbox({
      images: IMAGES,
      index: 0,
      onIndexChange: vi.fn<(next: number | null) => void>(),
    });

    const stage = requireEl('[data-slot="image-lightbox-stage"]');
    const canvas = requireEl('[data-slot="image-lightbox-canvas"]');
    const img = requireImage('[data-slot="image-lightbox-image"]');
    mockStageAndImageGeometry(stage, img, {
      viewportWidth: 1000,
      viewportHeight: 800,
      baseWidth: 800,
      baseHeight: 600,
    });

    const wheelEvent = createWheelEvent({
      deltaY: -120,
      clientX: 700,
      clientY: 500,
    });
    act(() => {
      stage.dispatchEvent(wheelEvent);
    });
    expect(wheelEvent.defaultPrevented).toBeTruthy();

    const afterWheel = parseTransform(canvas.style.transform);
    expect(afterWheel.scale).toBeGreaterThan(1.2);
    // Zooming toward bottom-right cursor pulls the canvas negatively along x/y.
    expect(afterWheel.x).toBeLessThan(0);
    expect(afterWheel.y).toBeLessThan(0);
  });

  it("pans bounded within viewport on drag and guards blank-scrim close against drag release", () => {
    const onIndexChange = vi.fn<(next: number | null) => void>();
    renderLightbox({
      images: IMAGES,
      index: 0,
      onIndexChange,
    });

    const stage = requireEl('[data-slot="image-lightbox-stage"]');
    const canvas = requireEl('[data-slot="image-lightbox-canvas"]');
    const img = requireImage('[data-slot="image-lightbox-image"]');
    mockStageAndImageGeometry(stage, img, {
      viewportWidth: 1000,
      viewportHeight: 800,
      baseWidth: 800,
      baseHeight: 600,
    });

    act(() => {
      canvas.dispatchEvent(
        new MouseEvent("dblclick", {
          bubbles: true,
          cancelable: true,
          clientX: 500,
          clientY: 400,
        })
      );
    });
    expect(stage.className).toContain("cursor-grab");

    act(() => {
      dispatchPointer(stage, "pointerdown", { clientX: 500, clientY: 400 });
      dispatchPointer(stage, "pointermove", { clientX: 900, clientY: 100 });
    });
    expect(stage.className).toContain("cursor-grabbing");
    expect(parseTransform(canvas.style.transform)).toStrictEqual({
      x: 300,
      y: -200,
      scale: 2,
    });

    // Releasing after a >=4px drag and firing click on blank scrim must NOT close the lightbox.
    act(() => {
      dispatchPointer(stage, "pointerup", { clientX: 900, clientY: 100 });
      stage.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true })
      );
    });
    expect(onIndexChange).not.toHaveBeenCalled();

    // A clean click on blank scrim closes the lightbox.
    act(() => {
      dispatchPointer(stage, "pointerdown", { clientX: 40, clientY: 40 });
      dispatchPointer(stage, "pointerup", { clientX: 40, clientY: 40 });
      stage.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true })
      );
    });
    expect(onIndexChange).toHaveBeenCalledWith(null);
  });

  it("wraps gallery navigation via buttons and resets zoom", () => {
    act(() => {
      root.render(<GalleryHarness />);
    });

    const canvas = requireEl('[data-slot="image-lightbox-canvas"]');
    act(() => {
      dispatchKey(window, "+");
    });
    expect(parseTransform(canvas.style.transform).scale).toBeCloseTo(1.25, 2);

    act(() => {
      requireButton('[data-slot="image-lightbox-prev"]').click();
    });
    expect(requireEl('[data-slot="image-lightbox-counter"]').textContent).toBe(
      "3 / 3"
    );
    expect(parseTransform(canvas.style.transform)).toStrictEqual({
      x: 0,
      y: 0,
      scale: 1,
    });

    act(() => {
      requireButton('[data-slot="image-lightbox-next"]').click();
    });
    expect(requireEl('[data-slot="image-lightbox-counter"]').textContent).toBe(
      "1 / 3"
    );
  });

  it("wraps gallery navigation via Arrow keys in capture phase and ignores modified keys", () => {
    act(() => {
      root.render(<GalleryHarness />);
    });

    act(() => {
      dispatchKey(window, "ArrowLeft");
    });
    expect(requireEl('[data-slot="image-lightbox-counter"]').textContent).toBe(
      "3 / 3"
    );

    act(() => {
      dispatchKey(window, "ArrowRight", { ctrlKey: true });
    });
    expect(requireEl('[data-slot="image-lightbox-counter"]').textContent).toBe(
      "3 / 3"
    );

    // Capture-phase listener must still handle ArrowRight when the modal portal stops bubbling.
    const dialog = requireEl('[role="dialog"]');
    dialog.addEventListener("keydown", stopBubble);
    act(() => {
      dispatchKey(
        requireButton('[data-slot="image-lightbox-zoom-readout"]'),
        "ArrowRight"
      );
    });
    dialog.removeEventListener("keydown", stopBubble);
    expect(requireEl('[data-slot="image-lightbox-counter"]').textContent).toBe(
      "1 / 3"
    );
  });

  it("removes middle image while advancing to the next item", () => {
    const removedIds: string[] = [];

    act(() => {
      root.render(
        <RemovableHarness
          initialIndex={1}
          onRemoved={(id) => {
            removedIds.push(id);
          }}
          onRestoreFocus={vi.fn<() => void>()}
        />
      );
    });

    act(() => {
      requireButton('[data-slot="image-lightbox-remove"]').click();
    });
    expect(removedIds).toStrictEqual(["img-2"]);
    expect(requireEl('[data-slot="image-lightbox-counter"]').textContent).toBe(
      "2 / 2"
    );
    expect(requireEl('[data-slot="dialog-title"]').textContent).toBe(
      IMAGES[2]?.filename
    );
  });

  it("clamps last image removal and closes on final image with focus restore", async () => {
    const removedIds: string[] = [];
    const onRestoreFocus = vi.fn<() => void>();

    act(() => {
      root.render(
        <RemovableHarness
          initialIndex={2}
          onRemoved={(id) => {
            removedIds.push(id);
          }}
          onRestoreFocus={onRestoreFocus}
        />
      );
    });

    act(() => {
      requireButton('[data-slot="image-lightbox-remove"]').click();
    });
    expect(requireEl('[data-slot="dialog-title"]').textContent).toBe(
      IMAGES[1]?.filename
    );

    act(() => {
      requireButton('[data-slot="image-lightbox-remove"]').click();
    });
    act(() => {
      requireButton('[data-slot="image-lightbox-remove"]').click();
    });
    expect(removedIds).toStrictEqual(["img-3", "img-2", "img-1"]);
    expect(
      document.body.querySelector('[data-slot="image-lightbox"]')
    ).toBeNull();
    await flushMicrotasks();
    expect(onRestoreFocus).toHaveBeenCalledOnce();
  });

  it("closes in a single Escape press and via Close button, restoring focus once", async () => {
    const onIndexChange = vi.fn<(next: number | null) => void>();
    const onCloseRestoreFocus = vi.fn<() => void>();

    renderLightbox({
      images: IMAGES,
      index: 0,
      onIndexChange,
      onCloseRestoreFocus,
    });

    const dialog = requireEl('[data-slot="image-lightbox"]');
    act(() => {
      dispatchKey(dialog, "Escape");
    });
    expect(onIndexChange).toHaveBeenCalledWith(null);
    await flushMicrotasks();
    expect(onCloseRestoreFocus).toHaveBeenCalledOnce();

    onIndexChange.mockClear();
    onCloseRestoreFocus.mockClear();

    renderLightbox({
      images: IMAGES,
      index: 1,
      onIndexChange,
      onCloseRestoreFocus,
    });
    act(() => {
      requireButton('[data-slot="image-lightbox-close"]').click();
    });
    expect(onIndexChange).toHaveBeenCalledWith(null);
    await flushMicrotasks();
    expect(onCloseRestoreFocus).toHaveBeenCalledOnce();
  });

  it("has zero nested interactive elements and honors custom labels", () => {
    renderLightbox({
      images: IMAGES,
      index: 0,
      onIndexChange: vi.fn<(next: number | null) => void>(),
      onRemove: vi.fn<(id: string) => void>(),
      labels: {
        close: "Dismiss preview",
        remove: "Delete attachment",
        zoomFit: "Best fit",
        zoomActual: "Actual",
        dialogLabel: "Photo viewer",
        imageCounter: (current, total) =>
          `${String(current)} of ${String(total)}`,
      },
    });

    const dialog = requireEl('[data-slot="image-lightbox"]');
    const nestedInteractive = [...dialog.querySelectorAll("button")].filter(
      (button) =>
        button.querySelector("button, a, input, select, textarea") !== null
    );
    expect(nestedInteractive).toStrictEqual([]);
    expect(dialog.getAttribute("aria-label")).toBe("Photo viewer");
    expect(requireButtonByLabel("Dismiss preview")).toBeTruthy();
    expect(requireButtonByLabel("Delete attachment")).toBeTruthy();
    expect([
      requireButton('[data-slot="image-lightbox-zoom-readout"]').textContent,
      requireButton('[data-slot="image-lightbox-zoom-actual"]').textContent,
      requireEl('[data-slot="image-lightbox-counter"]').textContent,
    ]).toStrictEqual(["Best fit", "Actual", "1 of 3"]);
  });

  it("uses distinct scrim hover classes on nav and close buttons and consistent HUD surfaces", () => {
    renderLightbox({
      images: IMAGES,
      index: 0,
      onIndexChange: vi.fn<(next: number | null) => void>(),
    });

    const buttonChecks = [
      '[data-slot="image-lightbox-prev"]',
      '[data-slot="image-lightbox-next"]',
      '[data-slot="image-lightbox-close"]',
    ].map((selector) => {
      const { className } = requireButton(selector);
      return {
        selector,
        hasHoverSurface: className.includes("hover:bg-scrim-surface-hover"),
        hasHoverBorder: className.includes("hover:border-scrim-border-hover"),
        hasTranslucentSurface: className.includes("bg-scrim-surface/90"),
      };
    });
    expect(buttonChecks).toStrictEqual([
      {
        selector: '[data-slot="image-lightbox-prev"]',
        hasHoverSurface: true,
        hasHoverBorder: true,
        hasTranslucentSurface: false,
      },
      {
        selector: '[data-slot="image-lightbox-next"]',
        hasHoverSurface: true,
        hasHoverBorder: true,
        hasTranslucentSurface: false,
      },
      {
        selector: '[data-slot="image-lightbox-close"]',
        hasHoverSurface: true,
        hasHoverBorder: true,
        hasTranslucentSurface: false,
      },
    ]);

    const bottomCapsule = requireEl('[data-slot="image-lightbox-hud-bottom"]');
    expect({
      hasScrimSurface: bottomCapsule.className.includes("bg-scrim-surface"),
      hasTranslucentSurface: bottomCapsule.className.includes(
        "bg-scrim-surface/90"
      ),
    }).toStrictEqual({
      hasScrimSurface: true,
      hasTranslucentSurface: false,
    });
  });

  it("keeps top HUD capsule height and baseline alignment for long filenames", () => {
    const longFilename = `${"architecture-diagram-".repeat(6)}final.png`;

    renderLightbox({
      images: [
        {
          id: "img-long",
          src: "https://example.com/long.png",
          filename: longFilename,
          width: 960,
          height: 600,
          sizeBytes: 118_784,
        },
        ...IMAGES.slice(1),
      ],
      index: 0,
      onIndexChange: vi.fn<(next: number | null) => void>(),
    });

    const topHud = requireEl('[data-slot="image-lightbox-hud-top"]');
    const capsule = topHud.firstElementChild;
    if (!(capsule instanceof HTMLElement)) {
      throw new TypeError("Expected top HUD capsule element");
    }
    const title = requireEl('[data-slot="dialog-title"]');
    const meta = requireEl('[data-slot="image-lightbox-meta"]');

    expect(longFilename.length).toBeGreaterThan(100);
    expect({
      capsuleH7: capsule.classList.contains("h-7"),
      capsuleSurface: capsule.classList.contains("bg-scrim-surface"),
      capsuleNo90: !capsule.classList.contains("bg-scrim-surface/90"),
      titleText: title.textContent,
      titleClasses: [
        "min-w-0",
        "overflow-clip",
        "text-ellipsis",
        "whitespace-nowrap",
        "leading-none",
      ].every((token) => title.classList.contains(token)),
      metaLeadingNone: meta.classList.contains("leading-none"),
    }).toStrictEqual({
      capsuleH7: true,
      capsuleSurface: true,
      capsuleNo90: true,
      titleText: longFilename,
      titleClasses: true,
      metaLeadingNone: true,
    });
  });
});
