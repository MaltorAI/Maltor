# Documentation Rules (`docs/` & `AGENTS.md`)

1. **Single Source of Truth & Token Budget**:
   - Every architectural rule or policy lives in **one** canonical doc; other files link rather than repeat. Working code is the source of truth for implementation details.
   - **`AGENTS.md` budget**: Root `AGENTS.md <= 4.5 KB`, package/crate `AGENTS.md <= 1.5 KB`. Put hard Do/Don't guardrails and routing links only — never duplicate CSS values, file inventories, or architecture prose.
   - **`README.md` boundary**: Public repo root (`README.md` / `README.zh-CN.md`) plus thin index `README.md` files under `docs/` and `packages/*/docs/`. Private workspace packages carry no package-root `README.md`.
2. **Language & Directory Ownership**:
   - **English-only**: `docs/`, `packages/*/docs/`, and all `AGENTS.md` files.
   - **Bilingual pair**: Root `README.md` and `README.zh-CN.md`.
   - **Chinese-friendly**: `specs/` (`LEDGER.md`, `ELECTRON-SIDECAR-MIGRATION.md`, `{FEAT,BUG}-*.md`, `archive/` for superseded specs) and `docs/research/` (dated first-party CLI probes; competitor notes stay strictly in gitignored `docs/research/local/`).
3. **Code-Doc Parity & Evergreen Purity**:
   - Any PR altering boundaries, runtime/driver invariants, or ADRs MUST update canonical docs in the same PR.
   - **Zero progress/plan noise in evergreen files**: Never write migration waves, `"transitional"`, `"until cutover"`, or schedule status inside `LICENSE*`, `CONTRIBUTING.md`, `AGENTS.md`, `README*`, or `docs/`. Execution plans and status belong exclusively in `specs/`.
   - Use concise, plain engineering prose and tables; no hype, filler, or unverified versions.
