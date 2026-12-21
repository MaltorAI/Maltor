---
name: ui-workflow
description: Resume UI and product design decisions across sessions, compare screen or block options in running code, and verify reusable UI before handoff. Use for design discussions, screen/block prototyping, component selection, UI review and implementation via dev mock.
metadata:
  version: "2.0.0"
---

# UI workflow (Pure Code-First)

Repository code is the single source of truth. Design lives in code, verified in a real browser; external design tools are optional inspiration only.

## Restore the decision first

1. Read the project entry instructions, its current stack, package rules and durable UI record (`specs/UI.md`), then the nearest applicable package guidance. Treat a listed on-demand choice as the first candidate for its stated purpose. Check the installed version and real use separately. If a baseline exists, cite it before comparing alternatives. Follow the project's change policy.
2. Identify the requested outcome, current stage, last accepted choice, evidence, unresolved question and next smallest check. Prefer the user's latest explicit decision over an earlier exploration. Surface conflicts. If a record or preview is unavailable, continue from versioned evidence and name the gap.
3. Match the user's scope. Discussion stays read-only. Design sign-off authorizes neither backend/state-machine implementation nor publishing. During authorized design work, keep proposals separate from accepted decisions. Resume in place after interruptions by reading current files before mutating anything.

## Start at the user's level

| Layer | Responsibility | Examples |
| --- | --- | --- |
| L6 Flows | Goal, transitions and recovery | review → decide → resume |
| L5 Screens | A complete view of a task | project overview |
| L4 Layouts | Space and visibility | split panes, sheets |
| L3 Blocks | A product capability | composer, board |
| L2 Components | Reusable behavior with product meaning | model picker, session row |
| L1 Primitives | Input, focus, selection, feedback | button, popover |
| L0 Foundations | Shared values and assets | color roles, sizes, text styles, icons |

Start with the requested screen or block. Trace only the layers it needs. Use these layers to classify responsibilities, never to manufacture a folder, file, variant or React wrapper at each level.

**L0–L4 single source of truth is repository code (`packages/ui`, `@maltor/ui`)**: `L0` semantic CSS tokens + `ThemePack` engine (`styles/globals.css`, `theme/`), `L1` headless/`shadcn` primitives (`components/ui/`), `L2` domain-agnostic composites (`components/`), `L3` pure-Props blocks (`blocks/{slice}/`), and `L4` spatial layouts (`layouts/`). Consuming `apps/web` wires domain state through `features/{slice}` UI Adapters and `pages/{slice}`. If a brand-new repo has no frontend baseline, Step 0 initializes tokens, primitives and a minimal mock shell in code before any screen work.

## Explore L4–L6 without Figma by default

- State a concrete user story, trigger, observable result, primary device and one edge case that would change the decision.
- **Structural or flow split**: present at most **A/B two options + one explicit recommendation** in chat using ASCII spatial wireframes and Mermaid flow/state diagrams. Never block on reversible visual details (spacing, minor control order): apply project defaults and refine visually in running code.
- **Visual density or responsive comparison**: use a temporary `?__variant=a|b` query toggle inside the app's mock mode (`dev:mock`), then delete the unchosen branch right after sign-off. A disposable static wireframe HTML under 150 lines is allowed only when no frontend shell exists yet; never build multi-hundred-line fake SPA HTML prototypes.
- **External inspiration and optional Figma**: accept user screenshots and links directly. Treat Figma strictly as an optional low-fidelity wireframe whiteboard, only when a project links a Figma file and the user explicitly asks to use it — plain frames only, never rebuild code primitives, dual variables or Code Connect artifacts.
- **Component source discipline**: check local exports and the listed on-demand tech-stack choices first. Do not fan out broad external library surveys unless a concrete capability gap blocks the slice. External UI components must stay presentational (`Domain State -> UI Adapter -> Presentational Component`): never hijack app state or mix conflicting headless overlay primitives. See [the source guide](references/sources.md).

## 4-Gate Quality Bar for Prototype & Systemize (in `dev:mock`)

1. **Compiler and architecture invariants**: no hand-written overrides where generated primitives govern; semantic tokens only (no raw palette, no ad-hoc `dark:` color overrides); one-way layer imports; semantic paths `{slice}/{sub-capability?}/{variant?}/{leaf}` with redundant slice prefixes and generic `-panel`/`-showcase`/`-helper` suffixes omitted (split modules keep a public `index.ts`); project check command green.
2. **Composable blocks and standalone `apps/design-system` workbench (`pnpm dev:design`)**: L2/L3 blocks in `packages/ui` must be pure Props-driven (zero store, i18n, or network coupling). Extract a subcomponent when a part has independent overlay/state or at least two uses. Keep two distinct verification matrices in `apps/design-system` (`@maltor/design-system`, loopback `127.0.0.1:14311`):
   - **L1/L2 Primitives — 8 Micro Interaction States**: Default, Hover, Active/Pressed, Focus-Visible, Selected, width-locked Loading, Disabled, Error/Invalid (mostly provided by Base UI + `shadcn base-nova`, plus width-locked Loading and container `:focus-within`).
   - **L3/L5 Blocks — Dynamic Verification (`state-machine` + `variant` + `break`)**:
     - **`state-machine` (`?__state`)**: enumerate every real code-reachable branch of the block (session/scope phases, async/streaming, approval/error guards, inline menus, dictation, telemetry tiers) behind a dark neutral outside-design-system switcher. Never invent unreachable states.
     - **`variant` (`?__variant`)**: when exploring structural/density/emphasis alternatives on a single axis, compare candidates full-size behind a `?__variant` picker and delete unchosen branches after promotion.
     - **`break`**: stress-test hostile inputs (long bilingual text, ultra-long paths/branches, stacked attachments, over-limit counts, `390px` touch width) to catch wrapping, truncation, and overflow regressions.
   The standalone workbench is both the visual test bench and the live component catalog for coding agents, keeping `apps/web` production bundles completely free of showcase code. Defer Storybook until more than 25–30 stable blocks and shipped core flows exist.
3. **`better-*` 7-domain self-audit before presenting**: audit and fix `HIGH`/`MEDIUM` issues across `better-interface` (`better-ui`: concentric border radius `outer = inner + padding`, optical alignment, `@media (hover: hover)` pointer isolation), `better-layout`, `better-typography` (`tabular-nums`), `better-colors`, `better-accessibility` (WCAG 2.2 keyboard/focus/accessible names), `better-motion` / `transitions-polish` (fast asymmetric open / faster close, reduced motion), and `better-writing`.
4. **4-quadrant real browser screenshots**: capture rendered screenshots for `1280×800` desktop + `390×844` mobile × light/dark, then run an independent read-only visual review pass on core screens.

## Leave a resumable handoff

- Record in the project's UI spec (`specs/UI.md`): chosen design and reason, **rejected alternatives with reasons**, open gaps and the next slice. Keep it short enough to read on re-entry and keep one authority for each fact.
- Hand off real contract, backend and state-machine wiring to the project feature ledger (`feat-ledger`); design sign-off does not authorize that work.
- Test continuity by asking a fresh reader to recover the current decision, rejected choices, open gaps and next check from repository instructions alone.
