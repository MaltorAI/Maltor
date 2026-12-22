# `@maltor/ui` Theme Architecture

Maltor separates visual appearance into three independent layers: **UI ThemePacks**, **Code, Diff & Terminal Themes (Shiki Built-In Pairs)**, and **Font Channels**. All UI tokens are defined in pure `oklch(...)` inside `@maltor/ui`, while code blocks, `@pierre/diffs` diff views, and `@xterm/xterm` terminals share the same lazy-loaded Shiki built-in light/dark theme pairs so `apps/web` and `apps/design-system` stay 1:1 identical.

---

## 1. System Overview

```mermaid
flowchart LR
  subgraph State["Browser Preferences (localStorage + themeStore / fontStore)"]
    A["Appearance + UI ThemePack<br/>(system | light | dark + 44 OKLCH tokens)"]
    B["Code & Terminal Theme<br/>(github | vitesse | catppuccin | rose-pine)"]
    C["Font Channels & Sizes<br/>(Sans + Mono + Prose/Code px)"]
  end

  subgraph Root["document.documentElement"]
    R1["class='dark' + data-theme-switching<br/>inline --background / --card / ..."]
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
| **UI ThemePack** | Surface elevation (`S0–S2`), text, hairlines, buttons, focus ring, status families (44 pure OKLCH tokens) + `--radius` | `styles/globals.css` + `theme/catalog.ts` | `maltor.web.theme`, `maltor.web.theme.pack`, `maltor.web.theme.custom` |
| **Code, Diff & Terminal Theme** | Syntax highlighting, `@pierre/diffs` unified/split diff colors, and terminal surface/cursor/selection/ANSI 16 colors | `theme/code-themes.ts` + `shiki/themes/*.mjs` (lazy-loaded) | `maltor.web.theme.code` |
| **Font Channels** | UI & Prose (`Sans`), Code & Terminal (`Mono`), Prose size (`13–16px`), Code/Terminal size (`12–16px`), code ligatures toggle (no preset pairs) | `fonts/presets.ts` + `styles/globals.css` | `maltor.fontPreferences.v1` |

---

## 2. Curated Shiki Built-In Theme Pairs & Legacy Migration

Maltor no longer maintains custom hand-authored CSS syntax/diff/terminal palettes. Instead, every code theme ID maps to an official Shiki built-in light/dark pair that switches automatically with `themeStore`'s resolved appearance (`light` | `dark`):

| ID | Display Name | Light Shiki Theme | Dark Shiki Theme | Default |
| --- | --- | --- | --- | --- |
| `github` | GitHub | `github-light` | `github-dark` | **Yes** |
| `vitesse` | Vitesse | `vitesse-light` | `vitesse-dark` | No |
| `catppuccin` | Catppuccin | `catppuccin-latte` | `catppuccin-mocha` | No |
| `rose-pine` | Rosé Pine | `rose-pine-dawn` | `rose-pine` | No |

### Legacy Migration Rule

`normalizeCodeThemeId()` accepts any persisted or untrusted value and falls back to `"github"` (`DEFAULT_CODE_THEME_ID`). Previously persisted `"default"` values (from earlier custom-palette builds) migrate transparently to `"github"` on read without throwing or discarding other persisted theme preferences.

### Lazy-Loading & Bundle Boundary

- `loadShikiTheme(themeName)` in `packages/ui/src/theme/code-themes.ts` uses an explicit per-theme dynamic `import("shiki/themes/<name>.mjs")` map with in-memory caching, in-flight deduplication, and `subscribeShikiThemeCache()` notifications.
- `@maltor/ui/blocks/code/code-block` and `@maltor/ui/blocks/code/diff-view` wrap `@pierre/diffs/react` behind `React.lazy(...)` + `<Suspense>` boundaries (`pierre-file.tsx` / `pierre-diff.tsx`).
- As a result, neither `@pierre/diffs` nor Shiki themes/grammars ever enter the first-paint entry chunk (`index-*.js`) of `apps/web` or `apps/design-system`.

---

## 3. Code, Diff & Terminal Renderers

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

`@maltor/ui/blocks/code/code-block` (`CodeBlock`) and `@maltor/ui/blocks/code/diff-view` (`DiffView`) are pure-presentational `L3` blocks with zero store or i18n coupling:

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
- **Readable contrast in `apps/web`**: `apps/web/src/pages/diagnostics/terminal.tsx` sets `minimumContrastRatio: 4.5` on `new Terminal(...)` and re-syncs `terminal.options.theme` both synchronously and once the lazy `loadShikiTheme(...)` chunk resolves.
- **Ligature kill switch**: Terminals set `data-terminal-surface="true"`, which forces `font-variant-ligatures: none` regardless of the global `codeLigatures` setting.

---

## 4. UI ThemePack & Transient Preview Lifecycle

`MaltorThemePack` validates against a closed 44-key whitelist and strict single-line `oklch(...)` syntax (see [DESIGN.md §4](../../../specs/DESIGN.md#4-主题换肤与-themepack-规范theming) for full JSON schema and field rules).

To support live theme editing without polluting `localStorage` or leaking inline CSS variables when a user cancels, `themeStore` separates **persisted state** from **transient preview overrides**:

```mermaid
stateDiagram-v2
  [*] --> Persisted: initialize()
  Persisted --> Persisted: setTheme() / setActivePack() / setCodeTheme()
  Persisted --> TransientPreview: applyTransientThemeState()
  TransientPreview --> TransientPreview: applyTransientThemeState()
  TransientPreview --> Persisted: clearTransientThemeState() (cancel / close / Esc)
  TransientPreview --> Persisted: importCustomPack() + setActivePack() (save)
  Persisted --> Persisted: reloadFromStorage() (cross-tab sync)
```

| `themeStore` Method | Writes `localStorage`? | Behavior |
| --- | --- | --- |
| `setTheme` / `setActivePack` / `setCodeTheme` | Yes | Persists preference, clears conflicting transient override, updates `<html>` |
| `applyTransientThemeState(override)` | **No** | Applies in-memory `theme`, `previewPack`, or `codeThemeId` to `<html>`; sets `hasTransientOverride = true` |
| `clearTransientThemeState()` | **No** | Removes inline draft overrides and restores the exact persisted baseline |
| `reloadFromStorage()` | **No** | Re-reads all persisted keys and re-applies DOM state (used by `storage` listeners and iframe sandboxes) |

### 1-Frame Theme-Switch Transition Suppression

When switching appearance (`light`/`dark`), UI ThemePack, or Code & Terminal Theme, `themeStore` temporarily sets `html[data-theme-switching="true"]` and removes it after a double `requestAnimationFrame` tick (with a forced style reflow). `globals.css` disables CSS `transition` and `animation` while that attribute is present so every surface snaps crisply on the exact same frame without mismatched color smear.

---

## 5. Color Math & Contrast Guardrails

| Guardrail | Mechanism | Enforcement |
| --- | --- | --- |
| **Pure OKLCH CSS** | Rejects `#hex`, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()` across `packages/ui/src`, `apps/web/src`, `apps/design-system/src` | `pnpm css:check` |
| **Perceptual Gamut Reduction** | Binary-searches OKLCH chroma (`oklchToHex`) until linear sRGB channels fit `[0, 1]` before gamma encoding, preserving hue and lightness | `theme/color-math.ts` + unit tests |
| **WCAG Contrast Guard** | Measures only rendered UI pairs, thresholded by content kind (1.4.3 text `>= 4.5:1`, 1.4.3 large text `>= 3:1`, 1.4.11 non-text graphics/boundaries/focus rings `>= 3:1`), compositing translucent stacks such as dark `bg-input/30` / `bg-input/50` in encoded sRGB before relative luminance; `ring` is verified across all 6 bearing surfaces (`background`, `card`, `popover`, `muted`, `accent`, `sidebar`); `DEFAULT_*` token mirrors are asserted 1:1 against every whitelisted token in `globals.css` | `theme/contrast.ts`, `theme/contrast.test.ts`, `test/conformance/check-css.test.ts` (CI blocking for built-ins; non-blocking warning for custom packs) |

All built-in UI packs produce zero contrast violations in both appearances. Status solid icons are checked on `subtle`, `background`, `card`, `popover`, `muted`, and `sidebar`. `--destructive` is decoupled from `--status-danger-foreground` and uses the upstream shadcn literals (`oklch(0.577 0.245 27.325)` light / `oklch(0.704 0.191 22.216)` dark); `evaluateThemePackContrast` performs no inheritance, and gates `--destructive` on `background`/`card` text and light solid invalid borders (translucent `/10`/`/20`/`/30` fills, dark `/50` invalid borders, and sRGB gamut on `--destructive` are accepted upstream deviations). WCAG contrast composites encoded sRGB values. Linear-light conversion is used only by gamut conversion helpers.

---

## 6. Persistence & DOM Reference

| Key / Attribute | Scope | Default | Notes |
| --- | --- | --- | --- |
| `maltor.web.theme` | `localStorage` | `"system"` | `"system" \| "light" \| "dark"` |
| `maltor.web.theme.pack` | `localStorage` | `"default"` | Active UI `MaltorThemePack.id` |
| `maltor.web.theme.custom` | `localStorage` | `[]` | Array of validated user/community `MaltorThemePack` objects |
| `maltor.web.theme.code` | `localStorage` | `"github"` | `"github" \| "vitesse" \| "catppuccin" \| "rose-pine"` (legacy `"default"` migrates to `"github"`) |
| `maltor.fontPreferences.v1` | `localStorage` | `inter` + `jetbrains-mono` + `14`/`13` | `{ sansPresetId, monoPresetId, codeLigatures, proseFontSize, codeFontSize }` |
| `html.dark` | DOM class | System media query | Drives Tailwind `@custom-variant dark` and `.dark` token blocks |
| `html[data-theme-switching]` | DOM attribute | Unset | Set to `"true"` for 1 paint frame during theme transitions to suppress color smear |
| `html[data-code-theme]` | DOM attribute | `"github"` | Records the active curated Shiki theme pair ID |
| `html[data-font-sans]` | DOM attribute | `"inter"` | Sets `--app-font-sans` (UI + Prose) and `--diffs-header-font-family` |
| `html[data-font-mono]` | DOM attribute | `"jetbrains-mono"` | Sets `--app-font-mono` (Code + Terminal) and `--diffs-font-family` |
| `html[data-prose-size]` | DOM attribute | `"14"` | Sets `--app-prose-size` (`13`–`16px`) for `.maltor-prose` Markdown content |
| `html[data-code-size]` | DOM attribute | `"13"` | Sets `--app-code-size` (`12`–`16px`) for `@pierre/diffs` (`--diffs-font-size`) and `@xterm/xterm` |
| `html[data-code-ligatures]` | DOM attribute | `"off"` | `"on" \| "off"`; drives `--diffs-font-features`, always overridden by `[data-terminal-surface="true"]` |

## Related References

- [Package Rules](../AGENTS.md)
- [Design System Specification](../../../specs/DESIGN.md)
- [Tech Stack Baseline](../../../docs/tech-stack/README.md)
