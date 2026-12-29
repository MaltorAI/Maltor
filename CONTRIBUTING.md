# Contributing to Maltor

Thanks for helping improve Maltor. This guide covers the legal, build, and verification basics for contributions.

## Layered licensing and CLA

Maltor uses layered open-source licensing by path (see [`LICENSING.md`](./LICENSING.md) and [ADR 005](./docs/adrs/005-licensing-and-cloud-delivery.md)):

- `packages/contract`, `packages/ui`, `apps/design-system`, and reserved `apps/mobile` _(planned)_ are `Apache-2.0` (`./LICENSE-APACHE`).
- `crates/*`, `apps/daemon`, `apps/desktop`, and `apps/web` are `AGPL-3.0-only` (`./LICENSE-AGPL-3.0`).

Never copy `AGPL-3.0-only` code into `Apache-2.0` directories or the reverse.

Contributions to `AGPL-3.0-only` paths require accepting the project's Contributor License Agreement (CLA). The CLA grants the project owner the right to relicense those contributions under compatible terms, and AGPL-3.0-only contributions specifically reserve the project owner's commercial dual-licensing rights described in ADR 005. Open an issue or pull request and state your CLA acceptance in the description; maintainers will provide the current CLA text before merging.

## Conventional Commits

Commit messages must follow [Conventional Commits](https://www.conventionalcommits.org/) (`<type>(<scope>): <summary>`), matching `commitlint.config.ts`. Use clear English messages and avoid unrelated changes in the same commit.

## Local development and verification

Prerequisites: Node.js `>= 24.15.0` (see `.nvmrc`), pnpm `>= 12.0.0` via the pinned package manager, and Rust stable (2024 edition) for `crates/*`.

Install dependencies once per checkout:

```bash
pnpm install
```

Before opening a pull request, run the repository gate and spec check:

```bash
pnpm check
pnpm spec:check
```

`pnpm check` covers Rust formatting, clippy, and workspace tests, contract drift, build, formatting, lint, knip, unit tests, spec validation, and license checks. `pnpm spec:check` validates tracked ledger/spec requirements. Both must pass.

### Rust build cache in worktrees

When you work in multiple Git worktrees, use a shared compiler wrapper instead of sharing a single `CARGO_TARGET_DIR`:

```bash
export RUSTC_WRAPPER=sccache
```

A shared `CARGO_TARGET_DIR` across active worktrees corrupts incremental build state and can cause stale artifacts. Give each worktree its own target directory while letting `sccache` share compiled dependency output safely. Run `cargo sweep --time 7` periodically to prune stale incremental artifacts in `target/`.
