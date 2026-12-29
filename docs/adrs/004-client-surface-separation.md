# ADR 004: Client Surface Separation (Desktop/Tablet Workbench vs. Expo Mobile)

- **Status**: Accepted (amends [ADR 003](./003-multi-host-shell-and-auth.md))

## Context

Desktop/tablet orchestration and phone usage have conflicting interaction models:

| Surface | Interaction model |
| --- | --- |
| Desktop & wide-screen web / tablet | compact pointer controls, hover actions, keyboard shortcuts, multi-pane diffs and PTY |
| Phone | touch targets, virtual keyboard handling, single-hand navigation, camera QR pairing, lock-screen approvals, quick follow-ups |

Serving both from one responsive codebase forces compromises in desktop density and keyboard workflows, while iOS/Android push requirements differ structurally between global and China Mainland regions.

## Decision

1. **`apps/web` targets Desktop and Wide-Screen Tablets (`>= 768px`)**: bundled inside `apps/desktop`, served via `maltord start --web`, or hosted as static assets. Tablet browsers receive touch adaptations via `@media (pointer: coarse)` hit targets and virtual-keyboard viewport handling. `WorkspaceShell` compact mode remains a `< 768px` narrow-window fallback only and is not a phone product surface.
2. **`apps/mobile` uses Expo (React Native)**: dedicated phone workflows including camera QR pairing, biometric/SecureStore auth, one-tap approvals, Live Activities, and voice/quick follow-ups. It shares generated protocol schemas and `HostConnectionPool` semantics via `packages/contract` and shares zero UI code with `apps/web`.
3. **Dual-region lock-screen push**:
   - Redacted, zero-plaintext wake alerts dispatch directly from `maltord` to Expo Push (`exp.host`) for iOS (global and China Mainland via APNs) and global Android (FCM). Direct dispatch preserves push on pure LAN/Tailscale hosts without central account login.
   - China Mainland Android (no GMS/FCM) uses an optional foreground notification keep-alive service plus built-in outbound-only IM notification plugins (WeChat iLink long-polling, WeCom WS robot, Feishu). These IM channels carry explicit non-E2EE trust disclosure.

## Rejected Alternatives

| Alternative | Why rejected |
| --- | --- |
| Single responsive `apps/web` plus phone PWA | Conflicts between desktop density and touch/virtual-keyboard constraints; iOS Home-Screen PWA lacks native APNs push, Live Activities, and binds one VAPID key per registration. |
| Mobile-only backend | Duplicates daemon state, pairing, and orchestration, violating the thin-client host model. |
| Central authenticated push/notification account | Adds account/PII compliance burden and breaks push on LAN/Tailscale-only hosts. |

## Consequences

- Desktop/tablet workbench keeps pointer-dense spatial UI without phone compromises.
- Mobile push works without a central account; China Mainland Android push relies on explicit, disclosed notification channels rather than FCM.
- Two client codebases share protocol and connection semantics but not UI components.

## Revisit Triggers

- Revisit if phone usage proves read-only and narrow browser windows suffice, or a shared UI layer becomes viable without degrading desktop density.
- Revisit China Mainland Android delivery if GMS/FCM availability or official push APIs change.
