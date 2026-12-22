# `@maltor/ui` Theme Architecture

Maltor separates visual appearance into three independent layers: **UI ThemePacks**, **Code & Terminal Palettes**, and **Font Channels**. All colors are defined in pure `oklch(...)` inside `@maltor/ui`, so `apps/web` and `apps/design-system` render identical surfaces, syntax colors, diffs, and terminals.

---

## 1. System Overview

```mermaid
flowchart LR
  subgraph State["Browser Preferences (localStorage + themeStore / fontStore)"]
    A["Appearance + UI ThemePack<br/>(system | light | dark + 44 tokens)"]
    B["Code & Terminal Palette<br/>(default | github | catppuccin | vitesse)"]
    C["Font Channels & Sizes<br/>(Sans + Mono + Prose/Code px)"]
  end

  subgraph Root["document.documentElement"]
    R1["class='dark' + data-theme-switching<br/>inline --background / --card / ..."]
    R2["data-code-theme='...'<br/>35 pure OKLCH CSS tokens"]
    R3["data-font-sans / data-font-mono<br/>data-prose-size / data-code-size / data-code-ligatures"]
  end

  subgraph Targets["Renderers"]
    T1["Tailwind CSS v4 UI & Prose"]
    T2["@xterm/xterm<br/>via resolveTerminalTheme()"]
    T3["Shiki v4<br/>(streamdown / @pierre/diffs)"]
    T4["CodeMirror 6<br/>(HighlightStyle)"]
  end

  A --> R1
  B --> R2
  C --> R3

  R1 --> T1
  R1 -->|"backdrop (--card, --primary)"| T2
  R1 -->|"backdrop (--card, --hairline)"| T3
  R1 -->|"backdrop (--card, --muted)"| T4

  R2 --> T1
  R2 -->|"17 ANSI + selection tokens"| T2
  R2 -->|"14 --shiki-* aliases"| T3
  R2 -->|"12 --code-* tokens"| T4

  R3 --> T1
  R3 -->|"mono stack (ligatures forced off)"| T2
  R3 --> T3
  R3 --> T4
```

| Layer | Controls | Source of Truth | Storage Key |
| --- | --- | --- | --- |
| **UI ThemePack** | Surface elevation (`S0–S2`), text, hairlines, buttons, focus ring, status families (44 tokens) + `--radius` | `styles/globals.css` + `theme/catalog.ts` | `maltor.theme.v1`, `maltor.themePack.v1`, `maltor.customThemePacks.v1` |
| **Code & Terminal Palette** | Syntax highlighting (12), diff highlights (6), terminal ANSI 16 + selection (17) — **35 tokens** | `theme/code-themes.ts` + `styles/code-themes.css` | `maltor.codeTheme.v1` |
| **Font Channels** | UI & Prose (`Sans`), Code & Terminal (`Mono`), Prose size (`13–16px`), Code/Terminal size (`12–16px`), code ligatures toggle (no preset pairs) | `fonts/presets.ts` + `styles/globals.css` | `maltor.fontPreferences.v1` |

---

## 2. Surface Inheritance Rule

Code blocks, diffs, lightweight editors, and terminals **never define their own background color**. They inherit their canvas backdrop from the active UI ThemePack while taking foreground accents from the active Code & Terminal Palette.

| Concern | Owned By | Tokens Used |
| --- | --- | --- |
| Panel background, default foreground, subtle headers, dividers, cursor | **UI ThemePack** | `--card`, `--card-foreground`, `--muted`, `--hairline`, `--primary` |
| Syntax colors, diff line/word tint, ANSI 16 colors, terminal selection | **Code & Terminal Palette** | `--code-*`, `--diff-*`, `--terminal-*` |

This keeps code and terminal surfaces aligned with Warm Parchment, Pine & Mist, or any custom user ThemePack without clashing dark boxes or hardcoded hex panels.

### CSS Specificity Rule

Because `[data-code-theme="..."]` has the same specificity as `.dark`, light and dark palette blocks in `styles/code-themes.css` follow a strict selector order:

| Mode                 | Selector Pattern                      | Specificity |
| -------------------- | ------------------------------------- | ----------- |
| Default light / dark | `:root` / `.dark`                     | `(0, 1, 0)` |
| Named light palette  | `html[data-code-theme="github"]`      | `(0, 1, 1)` |
| Named dark palette   | `html.dark[data-code-theme="github"]` | `(0, 2, 1)` |

`html.dark[data-code-theme="..."]` always outranks the light selector, preventing dark-mode token leakage.

---

## 3. Code & Terminal Token Catalog (35 OKLCH Tokens)

### Built-In Palettes

All four built-in palettes ship both light and dark branches in pure `oklch(...)` and pass automated WCAG AA (`>= 4.5:1`) syntax/diff contrast tests against all three built-in UI ThemePacks (`default`, `parchment`, `pine-mist`) in both modes (24 combinations).

| ID | Display Name | Character |
| --- | --- | --- |
| `default` | Maltor Neutral | Balanced ink palette tuned for neutral and tinted paper surfaces |
| `github` | GitHub | Familiar crisp blue/crimson/purple/green code semantics |
| `catppuccin` | Catppuccin | Softer Latte (light) / Mocha (dark) pastel-balanced syntax and ANSI hues |
| `vitesse` | Vitesse | Low-fatigue muted teal, olive, and ochre palette |

### Syntax Tokens (`12 --code-*`)

| CSS Variable | Tailwind Utility | Semantic Role |
| --- | --- | --- |
| `--code-comment` | `text-code-comment` | Comments, docstrings |
| `--code-keyword` | `text-code-keyword` | Language keywords, control flow, modifiers |
| `--code-string` | `text-code-string` | String literals, template text |
| `--code-number` | `text-code-number` | Numeric literals, units |
| `--code-function` | `text-code-function` | Function and method identifiers |
| `--code-type` | `text-code-type` | Types, classes, interfaces |
| `--code-variable` | `text-code-variable` | Variables, parameters |
| `--code-constant` | `text-code-constant` | Constants, booleans, enums |
| `--code-operator` | `text-code-operator` | Operators (`=>`, `&&`, `?`) |
| `--code-punctuation` | `text-code-punctuation` | Brackets, braces, commas, semicolons |
| `--code-tag` | `text-code-tag` | HTML/JSX/XML tag names |
| `--code-property` | `text-code-property` | Object keys, attributes, CSS properties |

### Diff Tokens (`6 --diff-*`)

| CSS Variable | Tailwind Utility | Semantic Role |
| --- | --- | --- |
| `--diff-add-bg` | `bg-diff-add-bg` | Added line translucent tint |
| `--diff-add-word-bg` | `bg-diff-add-word-bg` | Inline added word highlight |
| `--diff-add-fg` | `text-diff-add-fg` | Added line text / `+` gutter marker |
| `--diff-del-bg` | `bg-diff-del-bg` | Removed line translucent tint |
| `--diff-del-word-bg` | `bg-diff-del-word-bg` | Inline removed word highlight |
| `--diff-del-fg` | `text-diff-del-fg` | Removed line text / `-` gutter marker |

### Terminal Tokens (`17 --terminal-*`)

| CSS Variable Group | Count | Role / `ITheme` Mapping |
| --- | --- | --- |
| `--terminal-ansi-{black,red,green,yellow,blue,magenta,cyan,white}` | 8 | Standard ANSI colors `0–7` |
| `--terminal-ansi-bright-{black,red,green,yellow,blue,magenta,cyan,white}` | 8 | Bright ANSI colors `8–15` |
| `--terminal-selection-bg` | 1 | Active selection fill (`selectionBackground`, translucent OKLCH); inactive selection scales its alpha by `0.6` |

---

## 4. Engine Bridges

```mermaid
flowchart TD
  CSS["35 Pure OKLCH CSS Tokens<br/>(--code-*, --diff-*, --terminal-*)"]
  CSS --> TW["Tailwind v4 @theme inline<br/>text-code-*, bg-diff-*, bg-terminal-ansi-*"]
  CSS --> XTERM["resolveTerminalTheme()<br/>CSS Color 4 gamut clip -> #rrggbb / #rrggbbaa"]
  CSS --> SHIKI["14 --shiki-* CSS aliases<br/>MALTOR_SHIKI_CSS_VARS"]
  CSS --> CM["12 Lezer tag mappings<br/>MALTOR_CODEMIRROR_SYNTAX_VARS"]

  XTERM --> XApp["@xterm/xterm (apps/web)"]
  SHIKI --> SApp["Shiki v4 createCssVariablesTheme<br/>(streamdown, @pierre/diffs)"]
  CM --> CApp["CodeMirror 6 HighlightStyle"]
```

### Terminal (`@xterm/xterm`)

`resolveTerminalTheme()` in `@maltor/ui/theme` converts active CSS tokens into a full 22-key xterm `ITheme` object (`background`, `foreground`, `cursor`, `cursorAccent`, `selectionBackground`, `selectionInactiveBackground`, plus 16 ANSI colors):

- **No `<canvas>` rasterization**: Pure TypeScript OKLCH → sRGB conversion works identically in browsers and Node tests.
- **Alpha-preserving selection (`#rrggbbaa`)**: xterm.js multiplies opaque `#rrggbb` selection values by an internal `0.3` opacity factor, but renders `#rrggbbaa` verbatim. `resolveTerminalTheme()` outputs 8-digit hex for `selectionBackground` and scales alpha by `0.6` for `selectionInactiveBackground`, avoiding double-transparency washout.
- **Ligature kill switch**: Terminals set `data-terminal-surface="true"`, which forces `font-variant-ligatures: none` regardless of the global `codeLigatures` setting.

### Shiki v4 (`streamdown` / `@pierre/diffs`)

`styles/code-themes.css` exposes all 14 official Shiki v4 `createCssVariablesTheme` variables (mirrored in `MALTOR_SHIKI_CSS_VARS`) so Markdown and Diff renderers switch themes with zero JS re-tokenization:

| Shiki CSS Variable | Maltor Target |
| --- | --- |
| `--shiki-foreground` | `var(--card-foreground)` |
| `--shiki-background` | `var(--card)` |
| `--shiki-token-constant` | `var(--code-constant)` |
| `--shiki-token-string` | `var(--code-string)` |
| `--shiki-token-comment` | `var(--code-comment)` |
| `--shiki-token-keyword` | `var(--code-keyword)` |
| `--shiki-token-parameter` | `var(--code-variable)` |
| `--shiki-token-function` | `var(--code-function)` |
| `--shiki-token-string-expression` | `var(--code-string)` |
| `--shiki-token-punctuation` | `var(--code-punctuation)` |
| `--shiki-token-link` | `var(--code-tag)` |
| `--shiki-ansi-black` / `--shiki-ansi-red` / `--shiki-ansi-green` | Corresponding `var(--terminal-ansi-*)` tokens |

### CodeMirror 6 (`@lezer/highlight`)

`MALTOR_CODEMIRROR_SYNTAX_VARS` maps all 12 syntax roles (`comment`, `keyword`, `string`, `number`, `function`, `type`, `variable`, `constant`, `operator`, `punctuation`, `tag`, `property`) to `var(--code-*)` for direct consumption inside `HighlightStyle.define(...)`.

---

## 5. UI ThemePack & Transient Preview Lifecycle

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

When switching appearance (`light`/`dark`), UI ThemePack, or Code & Terminal Palette, `themeStore` temporarily sets `html[data-theme-switching="true"]` and removes it after a double `requestAnimationFrame` tick (with a forced style reflow). `globals.css` disables CSS `transition` and `animation` while that attribute is present so every surface snaps crisply on the exact same frame without mismatched color smear.

---

## 6. Color Math & Contrast Guardrails

| Guardrail | Mechanism | Enforcement |
| --- | --- | --- |
| **Pure OKLCH CSS** | Rejects `#hex`, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()` across `packages/ui/src`, `apps/web/src`, `apps/design-system/src` | `pnpm css:check` |
| **Perceptual Gamut Reduction** | Binary-searches OKLCH chroma (`oklchToHex`) until linear sRGB channels fit `[0, 1]` before gamma encoding, preserving hue and lightness | `theme/color-math.ts` + unit tests |
| **WCAG Contrast Guard** | Measures only rendered pairs, thresholded by content kind (1.4.3 text `>= 4.5:1`, 1.4.3 large text `>= 3:1`, 1.4.11 non-text graphics/boundaries/focus rings `>= 3:1`), compositing translucent stacks such as dark `bg-input/30` / `bg-input/50` in encoded sRGB before relative luminance; `ring` is verified across all 6 bearing surfaces (`background`, `card`, `popover`, `muted`, `accent`, `sidebar`); `DEFAULT_*` token mirrors are asserted 1:1 against every whitelisted token in `globals.css` | `theme/contrast.ts`, `theme/contrast.test.ts`, `test/conformance/check-css.test.ts` (CI blocking for built-ins; non-blocking warning for custom packs) |

All built-in packs produce zero contrast violations in both appearances. Status solid icons are checked on `subtle`, `background`, `card`, `popover`, `muted`, and `sidebar`. `--destructive` is decoupled from `--status-danger-foreground` and uses the upstream shadcn literals (`oklch(0.577 0.245 27.325)` light / `oklch(0.704 0.191 22.216)` dark); `evaluateThemePackContrast` performs no inheritance, and gates `--destructive` on `background`/`card` text and light solid invalid borders (translucent `/10`/`/20`/`/30` fills, dark `/50` invalid borders, and sRGB gamut on `--destructive` are accepted upstream deviations). WCAG contrast composites encoded sRGB values. Linear-light conversion is used only by gamut conversion helpers.

---

## 7. Persistence & DOM Reference

| Key / Attribute | Scope | Default | Notes |
| --- | --- | --- | --- |
| `maltor.theme.v1` | `localStorage` | `"system"` | `"system" \| "light" \| "dark"` |
| `maltor.themePack.v1` | `localStorage` | `"default"` | Active UI `MaltorThemePack.id` |
| `maltor.customThemePacks.v1` | `localStorage` | `[]` | Array of validated user/community `MaltorThemePack` objects |
| `maltor.codeTheme.v1` | `localStorage` | `"default"` | `"default" \| "github" \| "catppuccin" \| "vitesse"` |
| `maltor.fontPreferences.v1` | `localStorage` | `inter` + `jetbrains-mono` + `14`/`13` | `{ sansPresetId, monoPresetId, codeLigatures, proseFontSize, codeFontSize }` |
| `html.dark` | DOM class | System media query | Drives Tailwind `@custom-variant dark` and `.dark` token blocks |
| `html[data-theme-switching]` | DOM attribute | Unset | Set to `"true"` for 1 paint frame during theme transitions to suppress color smear |
| `html[data-code-theme]` | DOM attribute | `"default"` | Activates the matching 35-token code/diff/terminal palette |
| `html[data-font-sans]` | DOM attribute | `"inter"` | Sets `--app-font-sans` (UI + Prose) |
| `html[data-font-mono]` | DOM attribute | `"jetbrains-mono"` | Sets `--app-font-mono` (Code + Terminal) |
| `html[data-prose-size]` | DOM attribute | `"14"` | Sets `--app-prose-size` (`13`–`16px`) for `.maltor-prose` Markdown content |
| `html[data-code-size]` | DOM attribute | `"13"` | Sets `--app-code-size` (`12`–`16px`) for code blocks and `@xterm/xterm` |
| `html[data-code-ligatures]` | DOM attribute | `"off"` | `"on" \| "off"`; always overridden by `[data-terminal-surface="true"]` |

## Related References

- [Package Rules](../AGENTS.md)
- [Design System Specification](../../../specs/DESIGN.md)
- [Tech Stack Baseline](../../../docs/tech-stack/README.md)
