# `@maltor/ui` Theme Architecture

Maltor separates visual appearance into three independent layers: **UI ThemePacks**, **Code, Diff & Terminal Themes (Shiki Built-In Pairs)**, and **Font Channels**. All UI tokens are defined in pure `oklch(...)` inside `@maltor/ui`, derived deterministically from 2–5 seed tokens plus an optional primary reverse-tint coefficient (`tint: 0–4`), while code blocks, `@pierre/diffs` diff views, and `@xterm/xterm` terminals share the same lazy-loaded Shiki built-in light/dark theme pairs so `apps/web` and `apps/design-system` stay 1:1 identical.

---

## 1. System Overview

```mermaid
flowchart LR
  subgraph State["Browser Preferences (localStorage + themeStore / fontStore)"]
    A["Appearance + UI ThemePack<br/>(system | light | dark + 2–5 seeds + tint 0–4 -> 29 OKLCH tokens)"]
    B["Code & Terminal Theme<br/>(github | vitesse | catppuccin | rose-pine)"]
    C["Font Channels & Sizes<br/>(Sans + Mono + Prose/Code px)"]
  end

  subgraph Root["document.documentElement"]
    R1["class='dark' + data-theme-switching<br/>29 semantic vars + --sidebar-hover / --primary-text / --sidebar-accent-unfocused"]
    R2["data-code-theme='...'<br/>lazy Shiki theme JSON pair"]
    R3["data-font-sans / data-font-mono<br/>data-prose-size / data-code-size / data-code-ligatures<br/>--diffs-font-* Shadow DOM vars"]
  end

  subgraph Targets["Renderers"]
    T1["Tailwind CSS v4 UI & Prose"]
    T2["@xterm/xterm<br/>via resolveTerminalTheme() + minimumContrastRatio: 4.5"]
    T3["@maltor/ui/blocks/code/*<br/>(lazy @pierre/diffs + Shiki)"]
  end

  A --> R1
  B --> R2
  C --> R3

  R1 --> T1
  R1 -->|"fallback surface tokens (--card, --primary)"| T2
  R1 -->|"resolved appearance (light | dark)"| T3

  R2 -->|"terminal.* / editor.* JSON keys"| T2
  R2 -->|"explicit { light, dark } + themeType props"| T3

  R3 --> T1
  R3 -->|"mono stack (ligatures forced off)"| T2
  R3 -->|"--diffs-font-family / --diffs-font-size / --diffs-font-features"| T3
```

| Layer | Controls | Source of Truth | Storage Key |
| --- | --- | --- | --- |
| **UI ThemePack** | 3-tier surface elevation (Recessed `--sidebar`, Canvas `--background`, Elevated `--card`/`--popover` + derived `--muted`/`--secondary`/`--accent`), `#1874DA` default `--primary` (`oklch(0.565 0.176 255.4)`), optional `tint` (`0`–`4%`) primary reverse-tinting, derived `0.5px` `--hairline` low-alpha `--border`/`--input`, unified `--ring: var(--primary)`, status families (`29` whitelisted OKLCH keys + internal `--sidebar-hover`, `--primary-text`, `--sidebar-accent-unfocused`) + `--radius` (`0.375rem`) | `styles/globals.css` + `theme/catalog.ts` + `theme/contrast.ts` | `maltor.web.theme`, `maltor.web.theme.pack`, `maltor.web.theme.custom` |
| **Code, Diff & Terminal Theme** | Syntax highlighting, `@pierre/diffs` unified/split diff colors, and terminal surface/cursor/selection/ANSI 16 colors | `theme/code-themes.ts` + `shiki/themes/*.mjs` (lazy-loaded) | `maltor.web.theme.code` |
| **Font Channels** | UI & Prose (`Sans`, default `"system"`), Code & Terminal (`Mono`, default `"system"`), 4-step per-OS UI scale (`12/13/14/16px` macOS vs `12/14/15/17px` Windows/Linux via `html[data-platform]`), Prose size (`13–16px`), Code/Terminal size (`12–16px`), code ligatures toggle | `fonts/presets.ts` + `styles/globals.css` | `maltor.fontPreferences.v1` |

---

## 2. Minimal ThemePack Seed Layer, `tint` Reverse-Tinting & 29-Token Resolution

Maltor eliminates the separate Accent layer and the four redundant `sidebar-*` alias tokens (`sidebar-primary`, `sidebar-primary-foreground`, `sidebar-border`, `sidebar-ring`). Every UI ThemePack is self-contained and resolves deterministically via `resolveThemeTokens(pack, appearance)`:

### Input Contract (`MaltorThemePack`)

- **Core seeds (2)**: `background`, `primary` (strict `oklch(...)` literals).
- **Optional fine-tune seeds (+3)**: `foreground`, `sidebar`, `primary-foreground`.
- **Optional reverse-tinting coefficient**: `tint?: number` in `[0, 4]` (representing `0%`–`4%`, default `0`).
- **Escape hatch**: `tokens.light` / `tokens.dark` accept any of the `29` whitelisted `ALLOWED_THEME_TOKEN_KEYS` (13 `surface + foreground` pairs + `border`, `input`, `ring`) so specialized packs (high-contrast, Dracula, Gruvbox) can override any semantic token explicitly. Unknown keys (including the removed `sidebar-*` aliases and internal derived variables) are rejected by `parseThemePack()`.
- **Static chart tokens**: `--chart-1`..`--chart-5` remain static defaults in `styles/globals.css` outside the 29-token ThemePack schema.

### Built-In Packs

| ID | Name | `tint` | Light Seeds | Dark Seeds |
| --- | --- | --- | --- | --- |
| `default` | Pure Neutral · 纯净灰 | `0` | `#FFFFFF` bg + `#1874DA` primary + `#FFFFFF` primary-fg | `#121215` bg + `#1874DA` primary + `#FFFFFF` primary-fg |
| `parchment` | Warm Parchment · 案头暖纸 | `2` | Warm paper bg + sepia ink + bronze primary | Deep espresso bg + warm ink + amber primary |
| `pine-mist` | Pine & Mist · 松烟墨 | `2.5` | Pale mist bg + ink + pine primary | Deep slate-pine bg + crisp ink + jade primary |

### Deterministic Auto-Derivation (`resolveThemeTokens`)

1. **`foreground`**: Auto-derived from `background` lightness (`L >= 0.5` → charcoal `oklch(0.18 min(c, 0.012) h)`; `L < 0.5` → crisp light ink `oklch(0.955 min(c, 0.008) h)`).
2. **`primary-foreground`**: Evaluates WCAG contrast of `primary` against `#FFFFFF` (`oklch(1 0 0)`) vs charcoal (`oklch(0.18 0.006 285)`): picks `#FFFFFF` when `>= 4.5:1` (e.g., `#1874DA` achieves `4.62:1` AA), otherwise picks whichever has higher contrast.
3. **`tintSource` normalization**: Normalizes `primary` lightness to `L = 0.55` (`oklch(0.55 c h)`) before mixing so very bright or dark primaries impart atmosphere without shifting neutral elevation steps.
4. **Reverse-tinting surface rules**:
   - **Light `--background` & `--card`**: Strictly locked at `0%` tint so long-form prose stays clean.
   - **`--sidebar`**: Derives neutral recessed/elevated base (`5%` foreground into background) and mixes `1 × tint%` of `tintSource` unless overridden.
   - **`--sidebar-accent`**: Mixes `2 × tint%` of `tintSource` over the neutral selection fill; when the desktop window loses focus (`html[data-window-focused="false"]`), `globals.css` resets `--sidebar-accent` to `--sidebar-accent-unfocused` (`0%`-tint neutral gray, using `!important` to override inline ThemePack tokens).
   - **Dark `--card`, `--popover`, and opaque border ink**: Mixes `0.5 × tint%` of `tintSource`. Border ink is tinted **before** applying translucent alpha (`/ 8%` for `--border`, `/ 11%` light or `/ 12%` dark for `--input`) so hairline opacity stays exact.
5. **`--muted-foreground`**: Mixes `64%` (light) / `70%` (dark) foreground into background, stepping upward deterministically if needed to guarantee `>= 4.5:1` AA across `background`, `card`, `popover`, `muted`, `sidebar`, `accent`, and `secondary`.
6. **Internal derived CSS variables** (excluded from the 29-token whitelist, always emitted by `globals.css` and `themeStore`):
   - `--sidebar-hover`: `50%` OKLab midpoint between `--sidebar` and `--sidebar-accent`.
   - `--primary-text`: Equals `--primary` in light mode when `>= 4.5:1` on canvas/card (else auto-darkened in gamut); auto-lightened in dark mode so small primary text/links achieve `>= 7:1` across dark `background`, `card`, and `sidebar` (e.g., `#1874DA` → `oklch(0.725 0.1448 255.4)` on `#121215`).
   - `--sidebar-accent-unfocused`: `0%`-tint neutral selection surface used by `html[data-window-focused="false"]`.
   - Focus ring tokens (CSS-only on `html`, not emitted by `themeStore`): `--focus-ring: color-mix(in oklab, var(--ring) 75%, transparent)` and `--focus-ring-destructive: color-mix(in oklab, var(--destructive) 75%, transparent)`. They track token switches automatically and drive the unified Scheme A `1.5px` zero-overflow focus policy (inset for controls/lists, 1px offset for inline links and checkboxes, `1.5px` centered splitters), while Tier 1 `[data-focus-tier="ambient"]` surfaces (Composer, terminal, code editor) render no colored focus ring.

---

## 3. Curated Shiki Built-In Theme Pairs & Legacy Migration

Maltor no longer maintains custom hand-authored CSS syntax/diff/terminal palettes. Instead, every code theme ID maps to an official Shiki built-in light/dark pair that switches automatically with `themeStore`'s resolved appearance (`light` | `dark`):

| ID | Display Name | Light Shiki Theme | Dark Shiki Theme | Default |
| --- | --- | --- | --- | --- |
| `github` | GitHub | `github-light` | `github-dark` | **Yes** |
| `vitesse` | Vitesse | `vitesse-light` | `vitesse-dark` | No |
| `catppuccin` | Catppuccin | `catppuccin-latte` | `catppuccin-mocha` | No |
| `rose-pine` | Rosé Pine | `rose-pine-dawn` | `rose-pine` | No |

### Legacy Migration Rule

`normalizeCodeThemeId()` accepts any persisted or untrusted value and falls back to `"github"` (`DEFAULT_CODE_THEME_ID`). Previously persisted `"default"` values (from earlier custom-palette builds) migrate transparently to `"github"` on read without throwing or discarding other persisted theme preferences. Legacy `maltor.web.theme.accent` keys or old `accentId` fields in `localStorage` are silently ignored.

### Lazy-Loading & Bundle Boundary

- `loadShikiTheme(themeName)` in `packages/ui/src/theme/code-themes.ts` uses an explicit per-theme dynamic `import("shiki/themes/<name>.mjs")` map with in-memory caching, in-flight deduplication, and `subscribeShikiThemeCache()` notifications.
- `@maltor/ui/blocks/code/code-block` and `@maltor/ui/blocks/code/diff-view` wrap `@pierre/diffs/react` behind `React.lazy(...)` + `<Suspense>` boundaries (`pierre-file.tsx` / `pierre-diff.tsx`).
- As a result, neither `@pierre/diffs` nor Shiki themes/grammars ever enter the first-paint entry chunk (`index-*.js`) of `apps/web` or `apps/design-system`.

---

## 4. Code, Diff & Terminal Renderers

```mermaid
flowchart TD
  PAIR["CodeThemeId + resolvedTheme<br/>resolveShikiThemePair() / resolveShikiThemeName()"]
  PAIR --> CODE["@maltor/ui/blocks/code/code-block<br/>lazy @pierre/diffs File (Shiki)"]
  PAIR --> DIFF["@maltor/ui/blocks/code/diff-view<br/>lazy @pierre/diffs MultiFileDiff (Shiki)"]
  PAIR --> LOADER["loadShikiTheme(themeName)<br/>lazy shiki/themes/*.mjs JSON"]
  LOADER --> XTERM["resolveTerminalTheme()<br/>terminal.* / editor.* + UI fallback -> #rrggbb / #rrggbbaa"]
  XTERM --> XApp["@xterm/xterm (apps/web, minimumContrastRatio: 4.5)"]
```

### Code Blocks & Diffs (`@pierre/diffs` + Shiki)

`@maltor/ui/blocks/code/code-block` (`CodeBlock`) and `@maltor/ui/blocks/code/diff-view` (`DiffView`) are pure-presentational Blocks with zero store or i18n coupling:

- **Explicit Shadow DOM theme sync**: `@pierre/diffs` defaults to `pierre-light`/`pierre-dark` with `themeType: "system"`. Both blocks always pass explicit `options.theme = { light: pair.light, dark: pair.dark }` and `options.themeType = appearance` via props (`buildPierreFileOptions` / `buildPierreDiffOptions`) so switching Maltor's appearance or code theme updates immediately even when OS color scheme differs.
- **Shadow DOM typography inheritance**: `packages/ui/src/styles/globals.css` binds `--diffs-font-family: var(--app-font-mono)`, `--diffs-header-font-family: var(--app-font-sans)`, `--diffs-font-size: var(--app-code-size)`, and `--diffs-font-features` (respecting `html[data-code-ligatures="on"]`) on `:root`, so `@pierre/diffs` Shadow DOM surfaces follow Maltor's font presets, code size, and ligatures automatically.

### Terminal (`@xterm/xterm`)

`resolveTerminalTheme()` in `@maltor/ui/theme` extracts a full 22-key `@xterm/xterm` `ITheme` object directly from the active Shiki built-in theme JSON:

| xterm `ITheme` Field | Shiki JSON Priority | Deterministic Fallback |
| --- | --- | --- |
| `background` | `terminal.background` → `editor.background` | UI `--card` |
| `foreground` | `terminal.foreground` → `editor.foreground` | UI `--card-foreground` |
| `cursor` | `terminalCursor.foreground` → `editorCursor.foreground` | UI `--primary` |
| `cursorAccent` | `terminalCursor.background` | UI `--primary-foreground` |
| `selectionBackground` | `terminal.selectionBackground` → `editor.selectionBackground` | Mode-matched translucent accent `#rrggbbaa` |
| `selectionInactiveBackground` | `terminal.inactiveSelectionBackground` → `editor.inactiveSelectionBackground` | Active selection alpha scaled by `0.6` |
| `black` .. `brightWhite` (16 keys) | `terminal.ansiBlack` .. `terminal.ansiBrightWhite` | Mode-matched standard ANSI 16 fallback |

- **Alpha-preserving selection (`#rrggbbaa`)**: xterm.js multiplies opaque `#rrggbb` selection values by an internal `0.3` opacity factor, whereas `#rrggbbaa` is rendered verbatim. `resolveTerminalTheme()` always emits 8-digit `#rrggbbaa` for active and inactive selection (converting opaque Shiki selection colors such as Catppuccin's `#acb0be` to translucent `#rrggbbaa` with `0.35` alpha), avoiding solid-block selection or double-transparency washout.
- **Readable contrast in `apps/web`**: `apps/web/src/features/workspace/components/docked-terminal.tsx` sets `minimumContrastRatio: 4.5` on `new Terminal(...)` and re-syncs `terminal.options.theme` both synchronously and once the lazy `loadShikiTheme(...)` chunk resolves.
- **Ligature kill switch**: Terminals set `data-terminal-surface="true"`, which forces `font-variant-ligatures: none` regardless of the global `codeLigatures` setting.

---

## 5. UI ThemePack & Transient Preview Lifecycle

`MaltorThemePack` validates against a closed 29-key whitelist (`ALLOWED_THEME_TOKEN_KEYS`), bounded `tint` (`0`–`4`), and strict single-line `oklch(...)` syntax. `Pure Neutral` (`id: "default"`) writes zero inline variables to `<html>` because its resolved output is mirrored 1:1 in `styles/globals.css`; all other built-in and custom packs write their full resolved semantic and internal tokens inline and clean up every property when switching back.

To support live theme editing without polluting `localStorage` or leaking inline CSS variables when a user cancels, `themeStore` separates **persisted state** from **transient preview overrides**:

```mermaid
stateDiagram-v2
  [*] --> Persisted: initialize()
  Persisted --> Persisted: setTheme() / setActivePack() / setCodeTheme() / importCustomPack() / removeCustomPack() / resetToDefault()
  Persisted --> TransientPreview: applyTransientThemeState()
  TransientPreview --> TransientPreview: applyTransientThemeState()
  TransientPreview --> Persisted: clearTransientThemeState() (cancel / close / Esc)
  TransientPreview --> Persisted: importCustomPack() + setActivePack() (save)
  Persisted --> Persisted: reloadFromStorage() (cross-tab sync)
```

| `themeStore` Method | Writes `localStorage`? | Behavior |
| --- | --- | --- |
| `setTheme` / `setActivePack` / `setCodeTheme` | Yes | Persists preference, clears conflicting transient override, updates `<html>` |
| `setSystemDarkOverride(boolean \| null)` | **No** | Replaces `matchMedia` with an authoritative host OS dark signal (Linux Electron `nativeTheme`, `WQ-13`); commits only when resolved polarity changes; `null` falls back to `matchMedia` |
| `importCustomPack(jsonText)` | Yes | Validates with `parseThemePack()`, upserts the custom pack, and updates the active pack when its ID matches; returns `ThemePackParseResult` |
| `removeCustomPack(packId)` | Yes | Removes a custom pack and resets to `default` if it was active; returns whether it existed |
| `exportPackJson(packId?)` | **No** | Returns pretty-printed JSON for the given pack (falls back to the active pack) |
| `resetToDefault()` | Yes | Resets the active pack to `default` and clears transient draft overrides |
| `applyTransientThemeState(override)` | **No** | Applies in-memory `theme`, `previewPack`, or `codeThemeId` to `<html>`; sets `hasTransientOverride = true` |
| `clearTransientThemeState()` | **No** | Removes inline draft overrides and restores the exact persisted baseline |
| `reloadFromStorage()` | **No** | Re-reads all persisted keys and re-applies DOM state (used by `storage` listeners and iframe sandboxes) |

`createThemeStore()` attaches the `(prefers-color-scheme: dark)` media-query `change` listener at store construction time, and the handler commits to the DOM/store only when `theme === "system"`, the active pack supports `light dark`, and the resolved polarity actually changes, so redundant OS signals do not emit duplicate notifications. When a host shell has a more authoritative OS signal (Linux Electron `nativeTheme`), `setSystemDarkOverride()` takes precedence over `matchMedia` and resumes media-query tracking when cleared with `null`.

### 1-Frame Theme-Switch Transition Suppression

When switching appearance (`light`/`dark`), UI ThemePack, or Code & Terminal Theme, `themeStore` temporarily sets `html[data-theme-switching="true"]` and removes it after a double `requestAnimationFrame` tick (with a forced style reflow). `globals.css` disables CSS `transition` and `animation` while that attribute is present so every surface snaps crisply on the exact same frame without mismatched color smear.

---

## 6. Color Math & Contrast Guardrails

| Guardrail | Mechanism | Enforcement |
| --- | --- | --- |
| **Pure OKLCH CSS** | Rejects `#hex`, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()` across `packages/ui/src`, `apps/web/src`, `apps/design-system/src` | Code review |
| **Perceptual Gamut Reduction** | Binary-searches OKLCH chroma (`oklchToHex` / `clampChromaToSrgbGamut`) until linear sRGB channels fit `[0, 1]` before gamma encoding, preserving hue and lightness | `theme/color-math.ts` + unit tests |
| **WCAG Contrast Guard** | Scoped strictly to rendered body, muted, and status text pairs (1.4.3 `>= 4.5:1`), compositing translucent tints (such as `/10` status surfaces) in encoded sRGB before relative luminance; subtle `0.5px` low-alpha borders, focus rings, and surface elevation steps are intentionally ungated; `DEFAULT_*` semantic and internal tokens are asserted 1:1 against `globals.css` | `theme/contrast.ts`, `theme/contrast.test.ts`, `scripts/pre-paint-sync.test.ts` |

All built-in UI packs produce zero text contrast violations in both appearances, and `--primary-text` satisfies `>= 4.5:1` AA in light mode and `>= 7:1` in dark mode. `--destructive` uses the upstream shadcn literals (`oklch(0.577 0.245 27.325)` light / `oklch(0.704 0.191 22.216)` dark), while `--destructive-foreground` provides `>= 4.5:1` legible status text on neutral and `/10` tinted surfaces.

---

## 7. Persistence & DOM Reference

| Key / Attribute | Scope | Default | Notes |
| --- | --- | --- | --- |
| `maltor.web.theme` | `localStorage` | `"system"` | `"system" \| "light" \| "dark"` |
| `maltor.web.theme.pack` | `localStorage` | `"default"` | Active UI `MaltorThemePack.id` |
| `maltor.web.theme.custom` | `localStorage` | `[]` | Array of validated user/community `MaltorThemePack` objects |
| `maltor.web.theme.code` | `localStorage` | `"github"` | `"github" \| "vitesse" \| "catppuccin" \| "rose-pine"` (legacy `"default"` migrates to `"github"`) |
| `maltor.fontPreferences.v1` | `localStorage` | `system` + `system` + `14`/`13` | `{ sansPresetId, monoPresetId, codeLigatures, proseFontSize, codeFontSize }` |
| `html.dark` | DOM class | System media query | Drives Tailwind `@custom-variant dark` and `.dark` token blocks |
| `html[data-platform]` | DOM attribute | Host OS (`darwin` \| `win32` \| `linux`) | Adapts the 4-step `--ui-text-*` scale (`12/13/14/16px` macOS vs `12/14/15/17px` Windows/Linux), Windows dialog button ordering, and `8px` Chromium scrollbar styling on Windows/Linux (`DN-20`; macOS overlay scrollbars stay native) |
| `html[data-window-focused]` | DOM attribute | `"true"` | Resets `--sidebar-accent` back to `--sidebar-accent-unfocused` (`0%` neutral gray) and dims titlebar chrome slightly when unfocused |
| `html[data-theme-switching]` | DOM attribute | Unset | Set to `"true"` for 1 paint frame during theme transitions to suppress color smear |
| `html[data-code-theme]` | DOM attribute | `"github"` | Records the active curated Shiki theme pair ID |
| `html[data-font-sans]` | DOM attribute | `"system"` | Sets `--app-font-sans` (UI + Prose) and `--diffs-header-font-family` |
| `html[data-font-mono]` | DOM attribute | `"system"` | Sets `--app-font-mono` (Code + Terminal) and `--diffs-font-family` |
| `html[data-prose-size]` | DOM attribute | `"14"` | Sets `--app-prose-size` (`13`–`16px`) for `.maltor-prose` Markdown content |
| `html[data-code-size]` | DOM attribute | `"13"` | Sets `--app-code-size` (`12`–`16px`) for `@pierre/diffs` (`--diffs-font-size`) and `@xterm/xterm` |
| `html[data-code-ligatures]` | DOM attribute | `"off"` | `"on" \| "off"`; drives `--diffs-font-features`, always overridden by `[data-terminal-surface="true"]` |

## Related References

- [Package Rules](../AGENTS.md)
- [Design System Specification](../../../specs/DESIGN.md)
- [Tech Stack Baseline](../../../docs/tech-stack/README.md)
