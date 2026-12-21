# Documentation Rules (`docs/` & Co-Located Package Docs)

## Information Architecture (Single Source of Truth)

- **Index + Orthogonal Docs**: Every rule, architectural boundary, or policy lives in **one** authoritative document; other files link rather than repeat. Keep evergreen docs macro and durable — **real working code is the source of truth for implementation details** (supported by concise why-comments where invariants are non-obvious).
- **`README.md` vs. `AGENTS.md` Boundary**:
  - `README.md` is for humans: repo root (`README.md` / `README.zh-CN.md`) serves as the public front door, plus thin directory index `README.md` files under `docs/` and `packages/*/docs/`. **Private internal packages (`"private": true`) do not carry package-root `README.md` files** — add one only if a package is prepared for independent external publication.
  - `AGENTS.md` is for AI agents: concise guardrails (Do / Don't) and routing links, never duplicating long architecture prose.

## Source of Truth, Translations, and Exempt Directories

- **English (`docs/` & `packages/<pkg>/docs/`) is canonical**. Cross-repo architecture, ADR, tech-stack, engineering note, and co-located package docs live in English.
- **Chinese (`zh/`) is a 1:1 mirror**. Keep file paths, headings, Mermaid diagrams, code blocks, tables, and relative links synchronized when updating English docs.
- Agents should read English docs by default and ignore `zh/` mirrors unless updating translations.
- Do not add per-file cross-language mirror links inside `docs/` or `docs/zh/` (or inside `packages/<pkg>/docs/` and `packages/<pkg>/docs/zh/`); `zh/` mirrors the same relative paths automatically. The only exception is linking to an exempt single-language working directory (such as `docs/research/README.md`).
- Keep cross-package relative links accurate: `zh/` mirrors sit one directory level deeper than their English counterparts, so relative links leaving `docs/` or `packages/<pkg>/docs/` require one extra `../`.
- **Exempt single-language working directories** (Chinese-friendly single language; **no** EN/ZH mirror required):
  - `docs/research/` — dated external empirical research cache (first-party CLI probes and protocol/SDK teardowns; peer/competitor comparisons stay strictly in gitignored `docs/research/local/` and are never committed; every file carries probe date and tested versions).
  - `specs/` — local feature ledger (`specs/LEDGER.md`), spec contracts (`specs/{FEAT,BUG}-*.md`), and non-technical Product Capability Map (`specs/CAPABILITIES.md`).

## Code-Doc Sync & Code Review Parity Rule

- Any code change that alters architectural boundaries, runtime policies (`packages/agents/docs/runtime-policies.md`), protocol/driver invariants (`packages/agents/docs/protocol-and-drivers.md`), or ADRs MUST update both canonical English docs and their `zh/` 1:1 mirrors in the same PR.
- Code Review MUST verify doc-code parity and EN/ZH mirror parity before merge.

## Writing Style

- Use plain, concrete, concise engineering prose.
- Keep sentences short and prefer structured tables over long paragraphs.
- Never include hype, filler, or unverified benchmarks/versions.

## Directory Layout

| Directory | Purpose |
| --- | --- |
| `docs/architecture/` | System-wide macro topology, multi-host model, and security boundaries (EN + `zh/`) |
| `docs/adrs/` | Concise structural tradeoff records (EN + `zh/`) |
| `docs/tech-stack/` | Living dependency/tooling baseline (EN + `zh/`) |
| `docs/notes/` | Known future maintenance watchlist and upgrade triggers (EN + `zh/`) |
| `docs/research/` | Dated external empirical research cache (first-party CLI probes and protocol/SDK teardowns; single-language Chinese-friendly; exempt from `zh/` mirror) |
| `packages/agents/docs/` | Co-located macro agent substrate docs & roadmap (EN + `zh/`) |
| `packages/ui/docs/` | Co-located UI theme, code/diff/terminal palette, and transient `themeStore` architecture docs (EN + `zh/`) |
