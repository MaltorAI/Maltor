# ADR 005: Layered Licensing and Single-Domain Cloud Delivery

- **Status**: Accepted (amended by [ADR 006](./006-electron-thin-shell-and-rust-sidecar.md) for Electron updater artifacts)

## Context

Maltor ships a local-first open-source application with optional managed cloud services. The main repository must stay pure open source without a closed-source `ee/` directory or crippled local features, while sustaining commercial services and meeting client distribution constraints (including Apple App Store licensing rules and China Mainland network realities).

## Decision

1. **Layered open-source licensing in the main repository**:
   - **`Apache-2.0`** for `apps/{mobile,design-system}` and `packages/{contract,ui}`, preserving permissive client/design-system reuse and Apple iOS App Store DRM compatibility.
   - **`AGPL-3.0`** (with contributor CLA reserving sole-owner commercial dual-licensing rights) for `crates/*` and `apps/{daemon,desktop,web}`, preventing proprietary SaaS forks or rebranded closed distributions of the orchestration core and workbench.
2. **Commercial boundary outside the main repository**: No crippled local features and no closed-source `ee/` directory in the main repository. Managed services—hosted global/regional high-speed E2EE WebSocket relay, push quotas, and E2EE multi-device configuration sync—live in a separate private cloud repository (`maltor-cloud`). `maltord` and Expo expose a configurable `relayUrl` so self-hosted relays remain supported.
3. **Single-domain delivery with configurable mirror/relay hooks**: GitHub Releases hosts authoritative versioned installers, standalone `maltord` binaries (`embed-web`), `SHA256SUMS`, and release notes. Cloudflare provides the `$0` baseline under `maltorai.com`: site/docs on `maltorai.com`, Pages (`$0`) on `app.maltorai.com` for the static web workbench, R2 (`$0` egress) on `releases.maltorai.com` for desktop installers and Tauri updater artifacts, and Workers + Durable Objects on `relay.maltorai.com` for the stateless hibernating E2EE WS relay (client identifiers: `com.maltorai.desktop`, `com.maltorai.mobile`; deep-link scheme: `maltor://`). Updater endpoints, download mirrors, and Asia-Pacific/China-optimized edge relays remain configurable extension points—no paid domestic CDN or personal ICP filing is required in the baseline.

## Consequences

- Local capability remains fully open and unencumbered; commercial revenue depends on managed operational services rather than feature gating.
- Main-repo contributions require CLA acceptance for AGPL-licensed core crates.
- Self-hosted relay and static hosting remain first-class via configurable `relayUrl` and `--web`.

## Revisit Triggers

- Revisit license layering if legal review or distribution channel requirements change.
- Revisit cloud delivery topology if Cloudflare Workers/Durable Objects limits, egress terms, or regional connectivity triggers change.
