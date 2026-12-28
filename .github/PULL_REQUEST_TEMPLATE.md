## Summary

<!-- What does this PR change and why? Link related issue or spec in specs/ if applicable. -->

## Scope

- [ ] Rust runtime (`crates/*`, `apps/daemon`)
- [ ] Contracts (`crates/contract`, `packages/contract`)
- [ ] UI / Web (`packages/ui`, `apps/web`, `apps/design-system`)
- [ ] Desktop Electron shell (`apps/desktop`)
- [ ] CI / Release / Tooling (`.github/*`, `scripts/*`)
- [ ] Docs / Specs (`docs/*`, `specs/*`)

## Verification

- [ ] `pnpm check` passes locally
- [ ] `pnpm spec:check` passes (and ledger/spec updated if T2/T3)
- [ ] Contract regenerated (`pnpm contract:gen`) if OpenAPI/Rust schemas changed
- [ ] Relevant E2E tests run if UI/Electron/multi-host behavior changed

## Notes & Risks

<!-- Any breaking changes, manual migration steps, or edge cases to highlight for review. -->
