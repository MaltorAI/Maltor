# `@maltor/ui` Motion Standard

Maltor uses a restrained, interruptible desktop motion system aligned with `emil-design-eng`. Every transition communicates spatial continuity without delaying frequent keyboard or pointer workflows.

## 1. Design Principles

- **Restrained & fast**: Exits are slightly faster than enters; interactive UI stays `<= 250ms` (only overlay edge sheets exceed `300ms`).
- **Interruptible by default**: Overlay primitives use CSS transitions driven by Base UI `data-starting-style` / `data-ending-style` rather than `tw-animate-css` `@keyframes`, so reversing mid-flight retargets smoothly instead of snapping.
- **Right curve for the surface**:
  - `--ease-out-quint` (`cubic-bezier(0.22, 1, 0.36, 1)`) for overlays entering/exiting (`Tooltip`, `Popover`, `DropdownMenu`, `Select`, `Dialog`, `AlertDialog`).
  - `--ease-drawer` (`cubic-bezier(0.32, 0.72, 0, 1)`) for sliding surfaces (`Sheet`, docked `WorkspaceShell` sidebar, docked `WorkspacePanes` inspect/terminal, and synchronized titlebar inset).
  - Zero bounce (`bounce: 0`) on `motion/react` springs; calm desktop buttons use color/opacity feedback only (no `:active` press scale).
- **Single clear motion vector**: Trigger-anchored popovers scale cleanly from `var(--transform-origin)` without competing directional `translate`; centered modals scale from center without vertical float; sliding panels/sheets clip or slide solidly without fading to `opacity: 0`.
- **Blur discipline**: Never animate full-surface `backdrop-filter` blur. Short per-character `filter: blur(2px)` text-morph transitions are confined to `FlowText` in `packages/ui/src/blocks/composer/composer-controls.tsx` and short-circuit under `prefers-reduced-motion`.

## 2. Asymmetric Motion Budget

Defined in `src/styles/globals.css` (`:root`) and mirrored in `src/motion/presets.ts` (`MOTION_TIERS`).

| Tier | Surface | Enter | Exit | CSS Tokens | Easing |
| --- | --- | --- | --- | --- | --- |
| **L0** | Instant / micro | `120ms` | `100ms` | `--motion-instant-in` / `--motion-instant-out` | `--ease-out-quint` |
| **L1** | Tooltip | `125ms` | `100ms` | `--motion-tooltip-in` / `--motion-tooltip-out` | `--ease-out-quint` |
| **L1** | Popover / Menu / Select | `200ms` | `150ms` | `--motion-popover-in` / `--motion-popover-out` | `--ease-out-quint` |
| **L2** | Dialog / AlertDialog | `250ms` | `190ms` | `--motion-dialog-in` / `--motion-dialog-out` | `--ease-out-quint` |
| **L3** | Docked Panels | `240ms` | `210ms` | `--motion-panel-in` / `--motion-panel-out` | `--ease-drawer` |
| **L3** | Overlay Sheet | `360ms` | `260ms` | `--motion-sheet-in` / `--motion-sheet-out` | `--ease-drawer` |

## 3. Surface Assignments

| Surface | Behavior |
| --- | --- |
| List selection, keyboard focus, drag-resize, pane swap, theme switch | **0ms** instant |
| Buttons, icon buttons, inputs, select triggers | **L0** color/border/focus-ring only (no press scale/translate) |
| `Tooltip` | `500ms` hover-intent delay (`400ms` sibling timeout), `125/100ms` `opacity` + `scale-[0.97]` from `var(--transform-origin)`, instant across siblings (`data-[instant]:transition-none`) |
| `Popover`, `DropdownMenu`, `Select` | `200/150ms` `opacity` + `scale-[0.95]` from `var(--transform-origin)` (no extra directional translate) |
| `Dialog`, `AlertDialog` | Backdrop `opacity`; centered modal `250/190ms` `opacity` + `scale-[0.96]` from center (no vertical translate) |
| Docked Sidebar / Inspect / Terminal | `240/210ms` `--ease-drawer` solid edge clip with locked inner width/height (no `opacity: 0` or inner translate) + `visibility`/`inert` on close |
| `Sheet` overlay drawer | `360/260ms` `--ease-drawer` pure full-edge `translate` slide (no `opacity: 0`) |
| Composer `FlowText` label/status swap | Per-character `translate` + `opacity` + `filter: blur(2px)` morph (outgoing `220ms`, incoming `360ms`, staggered `18/22ms`), skipped entirely under `prefers-reduced-motion` |

## 4. Base UI & Tailwind v4 Rules

1. **Explicit resting values**: Declare `opacity-100 scale-100` (and `translate-0` on sliding sheets) on resting overlay states so WebKit never interpolates from `scale: none` or `translate: none`.
2. **Asymmetric durations**: Put `duration-[var(--motion-*-in)]` on the open class and `data-ending-style:duration-[var(--motion-*-out)]` on the closing state.
3. **Standalone `scale` and `translate`**: In Tailwind v4, `scale-*` and `translate-*` write to standalone CSS `scale`/`translate` properties, so declare `transition-[opacity,scale]` or `transition-[translate,opacity]`.
4. **Instant suppression flags**: Keep `data-[instant]:transition-none` on `Tooltip`, `Popover`, `DropdownMenuContent`, and `data-[align-trigger=true]:transition-none` on `SelectContent`.

## 5. Global Guards

- **Active pane resizing (`html[data-resizing="true"]`)**: Forces `transition-duration: 0ms !important` across workspace shell/pane containers so dragged splitters track 1:1.
- **Pane swapping (`[data-slot="workspace-panes"][data-swapping="true"]`)**: Suppresses column transitions for one synchronous layout flush before paint so primary/inspect swaps snap at `0ms`.
- **Theme swaps (`html[data-theme-switching="true"]`)**: Suppresses all transitions for one frame so palette changes never smear.
- **Reduced motion (`@media (prefers-reduced-motion: reduce)`)**: Gentler, not zero — drops spatial `scale`/`translate` and panel sliding while preserving soft opacity fades on overlays; `FlowText` renders the new value instantly without blur or slide morphs.
