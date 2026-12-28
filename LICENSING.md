# Maltor Licensing

This repository uses layered open-source licensing by path, as decided in [ADR 005](./docs/adrs/005-licensing-and-cloud-delivery.md). The full license texts live in this directory:

- [`LICENSE-APACHE`](./LICENSE-APACHE) — Apache License 2.0 (`Apache-2.0`)
- [`LICENSE-AGPL-3.0`](./LICENSE-AGPL-3.0) — GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)

## Path-level matrix

| Path | SPDX identifier | License text |
| --- | --- | --- |
| `packages/contract` | `Apache-2.0` | [`LICENSE-APACHE`](./LICENSE-APACHE) |
| `packages/ui` | `Apache-2.0` | [`LICENSE-APACHE`](./LICENSE-APACHE) |
| `apps/mobile` | `Apache-2.0` | [`LICENSE-APACHE`](./LICENSE-APACHE) |
| `apps/design-system` | `Apache-2.0` | [`LICENSE-APACHE`](./LICENSE-APACHE) |
| `crates/*` | `AGPL-3.0-only` | [`LICENSE-AGPL-3.0`](./LICENSE-AGPL-3.0) |
| `apps/daemon` | `AGPL-3.0-only` | [`LICENSE-AGPL-3.0`](./LICENSE-AGPL-3.0) |
| `apps/desktop` | `AGPL-3.0-only` | [`LICENSE-AGPL-3.0`](./LICENSE-AGPL-3.0) |
| `apps/web` | `AGPL-3.0-only` | [`LICENSE-AGPL-3.0`](./LICENSE-AGPL-3.0) |

## Boundary rule

Never copy `AGPL-3.0-only` code into an `Apache-2.0` directory (or vice versa without explicit permission from the copyright holder). Keep imports and shared code flowing through the public, permissively licensed contracts (`packages/contract`, `packages/ui`) instead of cross-copying implementation code between license tiers.
