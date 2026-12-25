# ADR 004: Client Surface Separation (Desktop/Web Workbench vs. Native Mobile Companion)

- **Status**: Accepted (amends mobile PWA / Web Push assumptions in ADR 003)

## Context

Desktop orchestration and phone usage have incompatible interaction models:

| Surface | Interaction model |
| --- | --- |
| Desktop & wide-screen Web | `28-32px` compact controls, pointer hover actions, keyboard shortcuts, spatial multi-pane diffs and PTY |
| Phone | `44x44px` touch targets, `16px` iOS zoom-free inputs, virtual keyboard occlusion, single-hand stack/sheet navigation, on-the-go monitoring and one-tap approvals |

Serving both from one responsive codebase forces `apps/web` to compromise its desktop density, hover affordances, and keyboard workflows for phone constraints. In addition, macOS Electron notarization already requires an Apple Developer Program account, so native iOS distribution, TestFlight, APNs push, and Live Activities add zero marginal account cost while avoiding iOS Home-Screen PWA friction and the single-VAPID-key multi-host Web Push limit (see [dependencies-and-caveats.md](../notes/dependencies-and-caveats.md#4-multi-host-web-push-vapid)).

## Decision

1. **`apps/web` converges on a Desktop & Wide-Screen Web Workbench (`>= 768px`)**: bundled inside `apps/desktop`, served via `maltord start --web [path]`, or hosted as static assets for desktop/wide-screen browser access (for example over Tailscale HTTPS). It does not compromise desktop density, hover affordances, or keyboard workflows for phone-sized viewports. `CompactShell` (`packages/ui/src/layouts/compact-shell.tsx`, covered by `e2e/mobile-shell.spec.ts`) remains only a narrow-window (`< 768px`) fallback for now; it is transitional, and no new phone-compromise UI or mobile PWA work belongs in `apps/web`.
2. **A dedicated native Mobile Companion serves phone workflows (`apps/mobile`, roadmap)**: native APNs/FCM push and Live Activities, lock-screen and one-tap approvals, camera QR pairing with `maltord pair`, OS Keychain/Keystore + biometric auth, and quick text/voice follow-up prompts. Its framework selection is deferred to its own spec.
3. **Share protocol and headless connection semantics, never UI surfaces**: `apps/desktop`, `apps/web`, and planned `apps/mobile` all connect directly to `maltord` over `@maltor/contract` (HTTP/oRPC + multiplexed WS, `daemonInstanceId` + `lastSeq` replay, `idempotencyKey`, SHA-256-hashed pairing tokens). No shared UI layer spans desktop and mobile.

### Rejected Alternatives

| Alternative | Why rejected |
| --- | --- |
| Single responsive `apps/web` + mobile PWA | Interaction models conflict: desktop density vs. touch and virtual-keyboard constraints force compromises on both. iOS Home-Screen PWA lacks native APNs push and Live Activities, and one `ServiceWorkerRegistration` binds a single `applicationServerKey`, breaking multi-host Web Push. |
| Separate mobile-only backend | Duplicates `maltord` state, auth, and orchestration, violating the thin-client host model ([ADR 002](./002-desktop-and-runtime.md), [ADR 003](./003-multi-host-shell-and-auth.md)). |

## Consequences

- `apps/web` stays focused on desktop & wide-screen density, pointer hover, and keyboard workflows.
- Phone background notifications and phone UX move to planned `apps/mobile`; `web-push` and `vite-plugin-pwa` are deferred/superseded for mobile.
- Native iOS distribution reuses the Apple Developer Program account already required for macOS notarization.
- Existing `CompactShell` and its E2E coverage remain narrow-window fallback only, not a supported phone product surface.

## Revisit Triggers

- Revisit only if phone usage proves to be read-only monitoring where a narrow browser window suffices, or if a shared cross-platform UI layer becomes viable without compromising desktop density.
- Revisit the native iOS path if TestFlight/App Store constraints or Apple Developer Program costs change.
- Revisit browser Web Push only if browser-only background notifications are required; the single-VAPID-key multi-host constraint remains.
